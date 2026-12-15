from __future__ import annotations

import json
import logging
import re
import time
from typing import Any
from urllib.parse import urlparse

import httpx
from langchain_core.tools import BaseTool, tool
from pydantic import BaseModel, ValidationError

from .config import AgentToolsConfig, get_config
from .retry import (
    RETRYABLE_HTTP_STATUS_CODES,
    NonRetryableToolError,
    RetryableToolError,
    with_exponential_backoff,
)
from .schemas import (
    NO_EVIDENCE_MESSAGE,
    CompetitorItem,
    CompetitorResearchOutput,
    FinancialCheckInput,
    FinancialCheckOutput,
    MarketFindingItem,
    MarketResearchOutput,
    MonthlyProjection,
    ResearchCompetitorsInput,
    ResearchMarketInput,
    ToolErrorRecord,
    WebSearchInput,
    WebSearchItem,
    WebSearchOutput,
)

logger = logging.getLogger(__name__)

_NUMERIC_SIGNAL_RE = re.compile(
    r"(\$|€|£|\d+(?:\.\d+)?\s*(?:%|percent|billion|million|trillion|cagr|bn|mn|b|m))",
    re.IGNORECASE,
)


def _is_valid_http_url(url: str) -> bool:
    parsed = urlparse(url.strip())
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def _truncate_snippet(text: str, max_len: int = 240) -> str:
    collapsed = " ".join(text.split())
    if len(collapsed) <= max_len:
        return collapsed
    return collapsed[: max_len - 3].rstrip() + "..."


def _extract_competitor_name(title: str, url: str) -> str:
    """Derive a clean display name strictly from the search result title or host."""
    cleaned_title = " ".join(title.split())
    if cleaned_title:
        for sep in (" | ", " - ", " — ", " – ", ": "):
            if sep in cleaned_title:
                candidate = cleaned_title.split(sep, 1)[0].strip()
                if 2 <= len(candidate) <= 60:
                    return candidate
        if len(cleaned_title) <= 60:
            return cleaned_title
        return cleaned_title[:57].rstrip() + "..."

    host = urlparse(url).netloc.lower().removeprefix("www.")
    return host or url


def _normalize_domain(url: str) -> str:
    return urlparse(url).netloc.lower().removeprefix("www.")


async def _tavily_search(
    query: str,
    *,
    max_results: int = 5,
    config: AgentToolsConfig | None = None,
) -> list[WebSearchItem]:
    """Query Tavily Search REST API asynchronously with exponential backoff."""
    cfg = config or get_config()
    if not cfg.tavily_api_key:
        raise NonRetryableToolError("TAVILY_API_KEY environment variable is not set.")

    endpoint = f"{cfg.tavily_base_url.rstrip('/')}/search"
    headers = {
        "Authorization": f"Bearer {cfg.tavily_api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "query": query,
        "search_depth": "basic",
        "max_results": max(1, min(max_results, 10)),
        "topic": "general",
        "include_answer": False,
        "include_raw_content": False,
    }

    async def _do_request() -> dict[str, Any]:
        async with httpx.AsyncClient(timeout=cfg.tavily_timeout_seconds) as client:
            response = await client.post(endpoint, headers=headers, json=payload)
            if response.status_code in RETRYABLE_HTTP_STATUS_CODES:
                retry_after_raw = response.headers.get("retry-after")
                retry_after = (
                    float(retry_after_raw)
                    if retry_after_raw and retry_after_raw.isdigit()
                    else None
                )
                raise RetryableToolError(
                    f"Tavily API transient error {response.status_code}: {response.text[:200]}",
                    retry_after=retry_after,
                )
            if response.status_code >= 400:
                raise NonRetryableToolError(
                    f"Tavily API error {response.status_code}: {response.text[:200]}"
                )
            data = response.json()
            if not isinstance(data, dict):
                raise RetryableToolError("Tavily API returned unexpected non-object JSON.")
            return data

    t0 = time.perf_counter()
    data = await with_exponential_backoff(
        _do_request,
        max_retries=cfg.max_retries,
        base_delay=cfg.retry_base_delay_seconds,
        max_delay=cfg.retry_max_delay_seconds,
        operation_name="tavily_search",
    )
    print(f"[TIMING] tavily_search query={query[:60]!r} duration={time.perf_counter() - t0:.2f}s", flush=True)

    raw_results = data.get("results") or []
    items: list[WebSearchItem] = []
    seen_urls: set[str] = set()

    for entry in raw_results:
        if not isinstance(entry, dict):
            continue
        url = str(entry.get("url") or "").strip()
        if not _is_valid_http_url(url) or url in seen_urls:
            continue
        title = " ".join(str(entry.get("title") or "").split()) or _normalize_domain(url)
        snippet = _truncate_snippet(str(entry.get("content") or entry.get("snippet") or ""))
        if not snippet:
            snippet = title
        seen_urls.add(url)
        items.append(WebSearchItem(title=title, url=url, snippet=snippet))

    return items


async def execute_web_search(
    params: WebSearchInput,
    *,
    max_results: int = 5,
    config: AgentToolsConfig | None = None,
) -> WebSearchOutput:
    """Run a live Tavily search and return grounded results with source URLs."""
    try:
        items = await _tavily_search(
            params.query,
            max_results=max_results,
            config=config,
        )
    except Exception as exc:
        logger.error("web_search failed for query=%r: %s", params.query, exc)
        return WebSearchOutput(
            status="error",
            query=params.query,
            results=[],
            message=f"web_search failed: {exc}",
        )

    if not items:
        return WebSearchOutput(
            status="unsupported_no_evidence",
            query=params.query,
            results=[],
            message=NO_EVIDENCE_MESSAGE,
        )

    return WebSearchOutput(
        status="ok",
        query=params.query,
        results=items,
        message=f"Found {len(items)} web search result(s).",
    )


async def execute_research_competitors(
    params: ResearchCompetitorsInput,
    *,
    config: AgentToolsConfig | None = None,
) -> CompetitorResearchOutput:
    """Find 3-5 real competitors using web_search internally; never invents sources."""
    desc = params.startup_description
    queries = [
        f"{desc} competitors alternatives",
        f"top startups companies {desc}",
    ]

    competitors: list[CompetitorItem] = []
    seen_domains: set[str] = set()
    seen_urls: set[str] = set()
    last_error: str | None = None

    for query in queries:
        if len(competitors) >= 5:
            break

        search_out = await execute_web_search(
            WebSearchInput(query=query[:300]),
            max_results=5,
            config=config,
        )
        if search_out.status == "error":
            last_error = search_out.message
            continue

        for hit in search_out.results:
            if len(competitors) >= 5:
                break
            domain = _normalize_domain(hit.url)
            if hit.url in seen_urls or (domain and domain in seen_domains):
                continue

            seen_urls.add(hit.url)
            if domain:
                seen_domains.add(domain)

            competitors.append(
                CompetitorItem(
                    name=_extract_competitor_name(hit.title, hit.url),
                    url=hit.url,
                    description=_truncate_snippet(hit.snippet, max_len=180),
                    source_url=hit.url,
                )
            )

        if len(competitors) >= 3:
            break

    if not competitors:
        if last_error:
            return CompetitorResearchOutput(
                status="error",
                startup_description=desc,
                competitors=[],
                message=f"Competitor research failed: {last_error}",
            )
        return CompetitorResearchOutput(
            status="unsupported_no_evidence",
            startup_description=desc,
            competitors=[],
            message=NO_EVIDENCE_MESSAGE,
        )

    return CompetitorResearchOutput(
        status="ok",
        startup_description=desc,
        competitors=competitors,
        message=f"Found {len(competitors)} grounded competitor source(s).",
    )


async def execute_research_market(
    params: ResearchMarketInput,
    *,
    config: AgentToolsConfig | None = None,
) -> MarketResearchOutput:
    """Find market size and demand signals using web_search internally."""
    queries = [
        f"{params.industry} market size growth demand {params.region}",
        f"{params.industry} market forecast report {params.region}",
    ]

    findings: list[MarketFindingItem] = []
    seen_urls: set[str] = set()
    last_error: str | None = None

    for query in queries:
        if len(findings) >= 5:
            break

        search_out = await execute_web_search(
            WebSearchInput(query=query[:300]),
            max_results=5,
            config=config,
        )
        if search_out.status == "error":
            last_error = search_out.message
            continue

        for hit in search_out.results:
            if len(findings) >= 5:
                break
            if hit.url in seen_urls:
                continue
            seen_urls.add(hit.url)
            findings.append(
                MarketFindingItem(
                    title=hit.title,
                    finding=_truncate_snippet(hit.snippet, max_len=240),
                    source_url=hit.url,
                    has_numeric_signal=bool(_NUMERIC_SIGNAL_RE.search(hit.snippet)),
                )
            )

        if len(findings) >= 3:
            break

    if not findings:
        if last_error:
            return MarketResearchOutput(
                status="error",
                industry=params.industry,
                region=params.region,
                findings=[],
                message=f"Market research failed: {last_error}",
            )
        return MarketResearchOutput(
            status="unsupported_no_evidence",
            industry=params.industry,
            region=params.region,
            findings=[],
            message=NO_EVIDENCE_MESSAGE,
        )

    return MarketResearchOutput(
        status="ok",
        industry=params.industry,
        region=params.region,
        findings=findings,
        message=f"Found {len(findings)} market finding(s) with source URLs.",
    )


def execute_financial_check(params: FinancialCheckInput) -> FinancialCheckOutput:
    """Pure Python startup financial projection and sanity checker (no LLM)."""
    monthly_rate = params.growth_rate / 100.0
    projections: list[MonthlyProjection] = []

    cumulative_net = 0.0
    min_cumulative_net = 0.0
    total_burn = 0.0
    break_even_month: int | None = None
    runway_exhausted_month: int | None = None

    for month in range(1, params.months + 1):
        projected_revenue = params.revenue * ((1.0 + monthly_rate) ** (month - 1))
        projected_revenue = max(0.0, round(projected_revenue, 2))
        costs = round(params.costs, 2)
        net_cash_flow = round(projected_revenue - costs, 2)
        monthly_burn = round(max(0.0, costs - projected_revenue), 2)

        cumulative_net = round(cumulative_net + net_cash_flow, 2)
        min_cumulative_net = min(min_cumulative_net, cumulative_net)
        total_burn = round(total_burn + monthly_burn, 2)

        if break_even_month is None and projected_revenue >= costs:
            break_even_month = month

        ending_cash: float | None = None
        if params.starting_cash > 0:
            ending_cash = round(params.starting_cash + cumulative_net, 2)
            if runway_exhausted_month is None and ending_cash <= 0:
                runway_exhausted_month = month

        projections.append(
            MonthlyProjection(
                month=month,
                revenue=projected_revenue,
                costs=costs,
                net_cash_flow=net_cash_flow,
                monthly_burn=monthly_burn,
                cumulative_net=cumulative_net,
                ending_cash=ending_cash,
            )
        )

    initial_monthly_burn = round(max(0.0, params.costs - params.revenue), 2)
    ending_monthly_revenue = projections[-1].revenue
    peak_capital_needed = round(abs(min(0.0, min_cumulative_net)), 2)

    runway_months: float | None
    if initial_monthly_burn == 0 and total_burn == 0:
        runway_months = None
        runway_status = "Cash-flow positive from Month 1 (no net burn)."
    elif params.starting_cash <= 0:
        runway_months = 0.0
        runway_status = (
            f"No starting cash provided; requires at least ${peak_capital_needed:,.2f} "
            f"to cover cumulative deficit over {params.months} months."
        )
    elif runway_exhausted_month is not None:
        runway_months = float(runway_exhausted_month)
        runway_status = (
            f"Cash runs out in Month {runway_exhausted_month} "
            f"(starting cash ${params.starting_cash:,.2f})."
        )
    else:
        final_cash = projections[-1].ending_cash or 0.0
        runway_months = float(params.months)
        runway_status = (
            f"Survives full {params.months}-month horizon with "
            f"${final_cash:,.2f} remaining."
        )

    flags: list[str] = []
    if params.growth_rate > 30.0 and params.months >= 12:
        multiplier = (1.0 + monthly_rate) ** (params.months - 1)
        flags.append(
            f"Unrealistic sustained hypergrowth: {params.growth_rate:.1f}% monthly growth "
            f"for {params.months} months implies a {multiplier:,.1f}x revenue jump."
        )
    elif params.growth_rate > 50.0 and params.months >= 6:
        flags.append(
            f"Extreme growth rate: {params.growth_rate:.1f}% MoM sustained for "
            f"{params.months} months rarely holds without heavy acquisition spend."
        )

    if params.revenue == 0.0 and params.growth_rate > 0.0:
        flags.append(
            "Zero-base compounding trap: starting revenue is $0, so percentage growth "
            "produces $0 revenue in every projected month."
        )

    if params.revenue > 0.0 and params.costs > 0.0 and ending_monthly_revenue > params.revenue * 5.0:
        flags.append(
            "Flat-cost scaling risk: revenue grows over 5x while monthly costs remain fixed. "
            "Real businesses incur higher CAC, support, hosting, and payroll costs as they scale."
        )

    if params.costs == 0.0 and params.revenue > 0.0:
        flags.append(
            "Missing cost structure: monthly costs are $0 despite active revenue. "
            "Include infrastructure, customer acquisition, and team costs."
        )

    if params.growth_rate < 0.0:
        flags.append(
            f"Shrinking revenue trajectory: {params.growth_rate:.1f}% monthly growth "
            "reduces revenue every month."
        )

    if break_even_month is None and initial_monthly_burn > 0.0:
        flags.append(
            f"Does not reach break-even within {params.months} months "
            f"(cumulative burn ${total_burn:,.2f})."
        )

    if params.starting_cash > 0.0 and runway_exhausted_month is not None:
        if break_even_month is None or runway_exhausted_month < break_even_month:
            flags.append(
                f"Funding gap: cash depletes in Month {runway_exhausted_month} before "
                "reaching break-even."
            )

    return FinancialCheckOutput(
        status="ok",
        assumptions={
            "starting_monthly_revenue": params.revenue,
            "monthly_costs": params.costs,
            "monthly_growth_rate_pct": params.growth_rate,
            "projection_months": params.months,
            "starting_cash": params.starting_cash,
        },
        initial_monthly_burn=initial_monthly_burn,
        ending_monthly_revenue=ending_monthly_revenue,
        total_burn_over_period=total_burn,
        peak_capital_needed=peak_capital_needed,
        break_even_month=break_even_month,
        runway_months=runway_months,
        runway_status=runway_status,
        flags=flags,
        monthly_projections=projections,
        message=(
            f"Computed {params.months}-month financial model with "
            f"{len(flags)} warning flag(s)."
        ),
    )


@tool("web_search", args_schema=WebSearchInput)
async def web_search(query: str) -> str:
    """Search the web for a specific startup claim, company, or news item.
    Call this only when competitor, market, or financial tools do not cover the claim.
    """
    result = await execute_web_search(WebSearchInput(query=query))
    return result.model_dump_json()


@tool("research_competitors", args_schema=ResearchCompetitorsInput)
async def research_competitors(startup_description: str) -> str:
    """Find 3 to 5 real competitors for a startup.
    Call this once with a short one-sentence description of what the startup builds.
    """
    result = await execute_research_competitors(
        ResearchCompetitorsInput(startup_description=startup_description)
    )
    return result.model_dump_json()


@tool("research_market", args_schema=ResearchMarketInput)
async def research_market(industry: str, region: str = "Global") -> str:
    """Find market size, growth, or demand signals for an industry and region.
    Call this once with the startup's target industry and region.
    """
    result = await execute_research_market(
        ResearchMarketInput(industry=industry, region=region)
    )
    return result.model_dump_json()


@tool("financial_check", args_schema=FinancialCheckInput)
async def financial_check(
    revenue: float,
    costs: float,
    growth_rate: float,
    months: int,
    starting_cash: float = 0.0,
) -> str:
    """Check monthly revenue projections, burn, runway, break-even, and unrealistic growth.
    Call ONLY when the pitch states revenue, costs, growth rate, or funding numbers.
    """
    result = execute_financial_check(
        FinancialCheckInput(
            revenue=revenue,
            costs=costs,
            growth_rate=growth_rate,
            months=months,
            starting_cash=starting_cash,
        )
    )
    return result.model_dump_json()


ALL_TOOLS: list[BaseTool] = [
    web_search,
    research_competitors,
    research_market,
    financial_check,
]

TOOL_INPUT_SCHEMAS: dict[str, type[BaseModel]] = {
    "web_search": WebSearchInput,
    "research_competitors": ResearchCompetitorsInput,
    "research_market": ResearchMarketInput,
    "financial_check": FinancialCheckInput,
}


async def validate_and_execute_tool(
    tool_name: str,
    raw_args: Any,
    *,
    config: AgentToolsConfig | None = None,
) -> tuple[bool, BaseModel | None, ToolErrorRecord | None]:
    """Strictly validate tool name and Pydantic args BEFORE executing the tool."""
    if tool_name not in TOOL_INPUT_SCHEMAS:
        valid_names = ", ".join(sorted(TOOL_INPUT_SCHEMAS.keys()))
        return (
            False,
            None,
            ToolErrorRecord(
                tool_name=tool_name or "unknown",
                error_type="unknown_tool",
                message=f"Unknown tool '{tool_name}'. Valid tools: {valid_names}.",
                raw_args=raw_args if isinstance(raw_args, dict) else None,
            ),
        )

    parsed_args: Any = raw_args
    if isinstance(raw_args, str):
        try:
            parsed_args = json.loads(raw_args)
        except json.JSONDecodeError as exc:
            return (
                False,
                None,
                ToolErrorRecord(
                    tool_name=tool_name,
                    error_type="malformed_arguments",
                    message=f"Arguments must be valid JSON object: {exc}",
                    raw_args=None,
                ),
            )

    if not isinstance(parsed_args, dict):
        return (
            False,
            None,
            ToolErrorRecord(
                tool_name=tool_name,
                error_type="malformed_arguments",
                message=f"Expected dict arguments for '{tool_name}', got {type(parsed_args).__name__}.",
                raw_args=None,
            ),
        )

    schema_cls = TOOL_INPUT_SCHEMAS[tool_name]
    try:
        validated = schema_cls.model_validate(parsed_args)
    except ValidationError as exc:
        short_errors = "; ".join(
            f"{'.'.join(str(loc) for loc in err['loc']) or 'input'}: {err['msg']}"
            for err in exc.errors()
        )
        return (
            False,
            None,
            ToolErrorRecord(
                tool_name=tool_name,
                error_type="validation_error",
                message=f"Invalid arguments for '{tool_name}': {short_errors}",
                raw_args=parsed_args,
            ),
        )

    t0 = time.perf_counter()
    try:
        if isinstance(validated, WebSearchInput):
            output: BaseModel = await execute_web_search(validated, config=config)
        elif isinstance(validated, ResearchCompetitorsInput):
            output = await execute_research_competitors(validated, config=config)
        elif isinstance(validated, ResearchMarketInput):
            output = await execute_research_market(validated, config=config)
        elif isinstance(validated, FinancialCheckInput):
            output = execute_financial_check(validated)
        else:
            raise NonRetryableToolError(f"Unhandled schema for tool '{tool_name}'.")
    except Exception as exc:
        print(f"[TIMING] tool_call tool={tool_name} status=exception duration={time.perf_counter() - t0:.2f}s", flush=True)
        logger.exception("Unexpected error running tool '%s'", tool_name)
        return (
            False,
            None,
            ToolErrorRecord(
                tool_name=tool_name,
                error_type="execution_error",
                message=f"Tool '{tool_name}' failed: {exc}",
                raw_args=parsed_args,
            ),
        )

    print(f"[TIMING] tool_call tool={tool_name} status={getattr(output, 'status', 'ok')} duration={time.perf_counter() - t0:.2f}s", flush=True)
    return True, output, None
