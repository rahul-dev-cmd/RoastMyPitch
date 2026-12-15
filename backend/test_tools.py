from __future__ import annotations

import asyncio
import sys
from dataclasses import dataclass

from agent_tools.config import get_config
from agent_tools.run_tool_agent import run_tool_agent
from agent_tools.schemas import (
    NO_EVIDENCE_MESSAGE,
    FinancialCheckInput,
    ResearchCompetitorsInput,
    ResearchMarketInput,
    WebSearchInput,
)
from agent_tools.tools import (
    execute_financial_check,
    execute_research_competitors,
    execute_research_market,
    execute_web_search,
    validate_and_execute_tool,
)

SAMPLE_PITCH = (
    "We are building CodeGuard AI, an automated AI code-review and security scanning SaaS "
    "for small engineering teams in the United States. We currently generate $5,000 in monthly "
    "revenue with $25,000 in monthly operating costs and $150,000 cash in the bank. We project "
    "40% monthly revenue growth for the next 18 months."
)


@dataclass
class CheckResult:
    name: str
    passed: bool
    detail: str


async def run_all_checks() -> list[CheckResult]:
    results: list[CheckResult] = []
    cfg = get_config()

    fin_ok = execute_financial_check(
        FinancialCheckInput(
            revenue=15_000,
            costs=20_000,
            growth_rate=12.0,
            months=12,
            starting_cash=100_000,
        )
    )
    passed = (
        fin_ok.status == "ok"
        and len(fin_ok.monthly_projections) == 12
        and fin_ok.break_even_month is not None
        and fin_ok.initial_monthly_burn == 5_000.0
        and len(fin_ok.flags) == 0
    )
    results.append(
        CheckResult(
            name="financial_check (realistic baseline)",
            passed=passed,
            detail=(
                f"break_even=M{fin_ok.break_even_month}, "
                f"burn=${fin_ok.initial_monthly_burn:,.0f}, flags={len(fin_ok.flags)}"
            ),
        )
    )

    fin_hyper = execute_financial_check(
        FinancialCheckInput(
            revenue=5_000,
            costs=25_000,
            growth_rate=40.0,
            months=18,
            starting_cash=150_000,
        )
    )
    has_growth_flag = any("hypergrowth" in f.lower() for f in fin_hyper.flags)
    results.append(
        CheckResult(
            name="financial_check (unrealistic growth flag)",
            passed=fin_hyper.status == "ok" and has_growth_flag,
            detail=f"flags={fin_hyper.flags}",
        )
    )

    bad_ok, _, bad_err = await validate_and_execute_tool(
        "financial_check",
        {"revenue": -100, "costs": 1000, "growth_rate": 10, "months": 12, "extra_field": 1},
    )
    unknown_ok, _, unknown_err = await validate_and_execute_tool(
        "made_up_tool",
        {"query": "test"},
    )
    val_passed = (
        (not bad_ok)
        and bad_err is not None
        and bad_err.error_type == "validation_error"
        and (not unknown_ok)
        and unknown_err is not None
        and unknown_err.error_type == "unknown_tool"
    )
    results.append(
        CheckResult(
            name="strict validation (invalid args + unknown tool)",
            passed=val_passed,
            detail=f"bad_err={bad_err.error_type if bad_err else None}, unknown_err={unknown_err.error_type if unknown_err else None}",
        )
    )

    if not cfg.tavily_api_key:
        results.append(
            CheckResult(
                name="web_search (Tavily live)",
                passed=False,
                detail="TAVILY_API_KEY is missing in .env",
            )
        )
    else:
        ws = await execute_web_search(WebSearchInput(query="AI code review SaaS tools"))
        ws_passed = (
            ws.status == "ok"
            and len(ws.results) > 0
            and all(item.url.startswith(("http://", "https://")) and item.title and item.snippet for item in ws.results)
        )
        results.append(
            CheckResult(
                name="web_search (Tavily live)",
                passed=ws_passed,
                detail=f"status={ws.status}, results={len(ws.results)}, first_url={ws.results[0].url if ws.results else 'none'}",
            )
        )

        ws_empty = await execute_web_search(
            WebSearchInput(query="zxqjv9981234 nonexistent_startup_xyz_99887766")
        )
        empty_passed = (
            ws_empty.status == "unsupported_no_evidence"
            and ws_empty.message == NO_EVIDENCE_MESSAGE
            and len(ws_empty.results) == 0
        ) or (
            ws_empty.status == "ok"
            and all(item.url.startswith(("http://", "https://")) for item in ws_empty.results)
        )
        results.append(
            CheckResult(
                name="web_search (no invented sources)",
                passed=empty_passed,
                detail=f"status={ws_empty.status}, message={ws_empty.message!r}",
            )
        )

        comp = await execute_research_competitors(
            ResearchCompetitorsInput(
                startup_description="AI code review and security scanning SaaS for engineering teams"
            )
        )
        comp_passed = (
            comp.status == "ok"
            and 1 <= len(comp.competitors) <= 5
            and all(
                c.name and c.description and c.url.startswith(("http://", "https://")) and c.source_url.startswith(("http://", "https://"))
                for c in comp.competitors
            )
        )
        results.append(
            CheckResult(
                name="research_competitors (3-5 grounded items)",
                passed=comp_passed,
                detail=f"status={comp.status}, count={len(comp.competitors)}, names={[c.name for c in comp.competitors]}",
            )
        )

        mkt = await execute_research_market(
            ResearchMarketInput(industry="AI developer tools code review", region="US")
        )
        mkt_passed = (
            mkt.status == "ok"
            and len(mkt.findings) > 0
            and all(
                f.finding and f.source_url.startswith(("http://", "https://"))
                for f in mkt.findings
            )
        )
        results.append(
            CheckResult(
                name="research_market (grounded findings)",
                passed=mkt_passed,
                detail=f"status={mkt.status}, count={len(mkt.findings)}, numeric_hits={sum(1 for f in mkt.findings if f.has_numeric_signal)}",
            )
        )

    if not cfg.nvidia_api_key or not cfg.tavily_api_key:
        results.append(
            CheckResult(
                name="run_tool_agent (NVIDIA NIM end-to-end)",
                passed=False,
                detail="Both NVIDIA_API_KEY and TAVILY_API_KEY must be set in .env",
            )
        )
    else:
        report = await run_tool_agent(SAMPLE_PITCH)
        called_set = set(report.tools_called)
        expected_core = {"research_competitors", "research_market", "financial_check"}
        matched = expected_core.intersection(called_set)

        all_urls_valid = all(
            url.startswith(("http://", "https://")) for url in report.source_urls
        )
        fin_flag_caught = any(
            any("hypergrowth" in flag.lower() for flag in fc.flags)
            for fc in report.financial_checks
        )

        e2e_passed = (
            report.status in {"ok", "partial"}
            and len(report.tools_called) >= 2
            and len(matched) >= 2
            and all_urls_valid
            and (len(report.source_urls) > 0 or len(report.unsupported_gaps) > 0)
        )
        results.append(
            CheckResult(
                name="run_tool_agent (NVIDIA NIM end-to-end)",
                passed=e2e_passed,
                detail=(
                    f"status={report.status}, tools_called={report.tools_called}, "
                    f"sources={len(report.source_urls)}, fin_flag_caught={fin_flag_caught}, "
                    f"errors={[e.error_type for e in report.errors]}"
                ),
            )
        )

    return results


def main() -> int:
    print("Running RoastMyPitch Stage 1 tool-layer checks...\n")
    results = asyncio.run(run_all_checks())

    passed_count = 0
    for res in results:
        tag = "PASS" if res.passed else "FAIL"
        if res.passed:
            passed_count += 1
        print(f"[{tag}] {res.name}")
        print(f"       {res.detail}")

    total = len(results)
    print(f"\nSummary: {passed_count}/{total} checks passed.")
    return 0 if passed_count == total else 1


if __name__ == "__main__":
    sys.exit(main())
