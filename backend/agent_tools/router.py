from __future__ import annotations

import json
import re
import time
from typing import Any

from fastapi import APIRouter, HTTPException
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel, ConfigDict, Field

from .config import get_config, get_llm
from .retry import with_exponential_backoff
from .run_tool_agent import run_tool_agent
from .schemas import (
    CompetitorResearchOutput,
    EvidenceReport,
    FinancialCheckInput,
    FinancialCheckOutput,
    MarketResearchOutput,
    ResearchCompetitorsInput,
    ResearchMarketInput,
    WebSearchInput,
    WebSearchOutput,
)
from .tools import (
    execute_financial_check,
    execute_research_competitors,
    execute_research_market,
    execute_web_search,
)

router = APIRouter(prefix="/api/research", tags=["agent-tools"])


class RunToolAgentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pitch_text: str = Field(..., min_length=5, max_length=8000)
    max_steps: int = Field(default=3, ge=1, le=5)


class SummarizeReportRequest(BaseModel):
    pitch_text: str = Field(..., min_length=3, max_length=12000)
    evidence_report: dict[str, Any] | None = None
    market_research: dict[str, Any] | None = None
    competitor_research: dict[str, Any] | None = None
    financial_check: dict[str, Any] | None = None
    debate: dict[str, Any] | None = None
    founder_pov: str | None = None


class SequentialReportSummary(BaseModel):
    executive_takeaway: str
    report_analysis_summary: list[str] = Field(default_factory=list)
    formulation_summary: list[str] = Field(default_factory=list)
    source_urls: list[str] = Field(default_factory=list)


def _extract_json_obj(raw: str) -> dict[str, Any]:
    cleaned = raw.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"```\s*$", "", cleaned).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("Model response did not contain valid JSON.")
    return json.loads(cleaned[start : end + 1])


def _collect_source_urls(payload: SummarizeReportRequest) -> list[str]:
    urls: list[str] = []

    def _add(url: Any) -> None:
        if isinstance(url, str) and url.startswith(("http://", "https://")) and url not in urls:
            urls.append(url)

    ev = payload.evidence_report or {}
    for u in ev.get("source_urls") or []:
        _add(u)
    for m in ev.get("market_research") or []:
        for f in m.get("findings") or []:
            _add(f.get("source_url"))
    for c in ev.get("competitor_research") or []:
        for item in c.get("competitors") or []:
            _add(item.get("source_url"))
            _add(item.get("url"))

    if payload.market_research:
        for f in payload.market_research.get("findings") or []:
            _add(f.get("source_url"))
    if payload.competitor_research:
        for item in payload.competitor_research.get("competitors") or []:
            _add(item.get("source_url"))
            _add(item.get("url"))

    return urls


async def generate_sequential_summary(
    payload: SummarizeReportRequest,
) -> SequentialReportSummary:
    """Analyze all AI-generated report sections and summarize them in sequence."""
    cfg = get_config()
    llm = get_llm(cfg, max_tokens=550)
    if "nemotron" in cfg.llm_model.lower():
        llm = llm.bind(extra_body={"chat_template_kwargs": {"enable_thinking": False}})

    context_sections: list[str] = [f"Startup Pitch:\n{payload.pitch_text.strip()}"]
    if payload.founder_pov and payload.founder_pov.strip():
        context_sections.append(
            f"Founder Point of View (Why worth building):\n{payload.founder_pov.strip()}"
        )
    if payload.market_research:
        context_sections.append(
            f"Market Research Output:\n{json.dumps(payload.market_research, ensure_ascii=False)[:3000]}"
        )
    if payload.competitor_research:
        context_sections.append(
            f"Competitor Research Output:\n{json.dumps(payload.competitor_research, ensure_ascii=False)[:3000]}"
        )
    if payload.financial_check:
        context_sections.append(
            f"Financial Check Output:\n{json.dumps(payload.financial_check, ensure_ascii=False)[:2500]}"
        )
    if payload.evidence_report:
        context_sections.append(
            f"Evidence Report:\n{json.dumps(payload.evidence_report, ensure_ascii=False)[:4500]}"
        )
    if payload.debate:
        context_sections.append(
            f"3-Agent Debate:\n{json.dumps(payload.debate, ensure_ascii=False)[:4000]}"
        )

    system_prompt = (
        "You are an editorial startup research synthesizer. Analyze ALL provided AI-generated "
        "information (market research, competitor findings, financial checks, 3-agent debate, "
        "and founder POV) and summarize it IN STRICT SEQUENCE across two sections.\n"
        "Return ONLY valid JSON with this exact schema. Keep executive_takeaway <= 20 words and EACH bullet <= 15 words (~130 words total across all fields):\n"
        "{\n"
        '  "executive_takeaway": "<1-2 concise sentences>",\n'
        '  "report_analysis_summary": [\n'
        '    "Step 1 — Market & Timing: <concise grounded finding>",\n'
        '    "Step 2 — Competitors & Risks: <concise competitors and financial/execution risks>",\n'
        '    "Step 3 — Debate & POV Fit: <how founder POV reconciles with analyst verdict>"\n'
        "  ],\n"
        '  "formulation_summary": [\n'
        '    "Step 1 — Core Thesis & Moat: <refined target buyer and differentiation>",\n'
        '    "Step 2 — GTM & Pricing Wedge: <practical first wedge and revenue model>",\n'
        '    "Step 3 — Next Validation Step: <immediate proof point to execute next>"\n'
        "  ]\n"
        "}\n"
        "Never invent statistics or URLs not present in the input."
    )

    messages = [
        SystemMessage(content=system_prompt),
        HumanMessage(content="\n\n---\n\n".join(context_sections)),
    ]

    t0 = time.perf_counter()
    response = await with_exponential_backoff(
        lambda: llm.ainvoke(messages),
        max_retries=cfg.max_retries,
        base_delay=cfg.retry_base_delay_seconds,
        max_delay=cfg.retry_max_delay_seconds,
        operation_name="sequential_report_summary",
    )
    print(f"[TIMING] llm_call agent=sequential_summary model={cfg.llm_model} duration={time.perf_counter() - t0:.2f}s", flush=True)

    raw_content = response.content if isinstance(response.content, str) else str(response.content)
    parsed = _extract_json_obj(raw_content)

    return SequentialReportSummary(
        executive_takeaway=str(parsed.get("executive_takeaway") or "").strip(),
        report_analysis_summary=[
            str(x).strip() for x in (parsed.get("report_analysis_summary") or []) if str(x).strip()
        ],
        formulation_summary=[
            str(x).strip() for x in (parsed.get("formulation_summary") or []) if str(x).strip()
        ],
        source_urls=_collect_source_urls(payload),
    )


@router.post("/run", response_model=EvidenceReport)
async def api_run_tool_agent(payload: RunToolAgentRequest) -> EvidenceReport:
    """Run the end-to-end Stage 1 tool-calling agent for a startup pitch."""
    t0 = time.perf_counter()
    res = await run_tool_agent(payload.pitch_text, max_steps=payload.max_steps)
    print(f"[TIMING] request=/api/research/run total={time.perf_counter() - t0:.2f}s", flush=True)
    return res


@router.post("/summarize", response_model=SequentialReportSummary)
async def api_summarize_report(payload: SummarizeReportRequest) -> SequentialReportSummary:
    """Analyze all generated AI report sections and return sequential Report Analysis & Formulation summaries."""
    t0 = time.perf_counter()
    try:
        res = await generate_sequential_summary(payload)
        print(f"[TIMING] request=/api/research/summarize total={time.perf_counter() - t0:.2f}s", flush=True)
        return res
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to summarize report: {exc}") from exc


@router.post("/web-search", response_model=WebSearchOutput)
async def api_web_search(payload: WebSearchInput) -> WebSearchOutput:
    """Run a single grounded Tavily web search."""
    t0 = time.perf_counter()
    res = await execute_web_search(payload)
    print(f"[TIMING] request=/api/research/web-search total={time.perf_counter() - t0:.2f}s", flush=True)
    return res


@router.post("/competitors", response_model=CompetitorResearchOutput)
async def api_research_competitors(
    payload: ResearchCompetitorsInput,
) -> CompetitorResearchOutput:
    """Find 3-5 grounded competitors with source URLs."""
    t0 = time.perf_counter()
    res = await execute_research_competitors(payload)
    print(f"[TIMING] request=/api/research/competitors total={time.perf_counter() - t0:.2f}s", flush=True)
    return res


@router.post("/market", response_model=MarketResearchOutput)
async def api_research_market(payload: ResearchMarketInput) -> MarketResearchOutput:
    """Find grounded market size and demand signals with source URLs."""
    t0 = time.perf_counter()
    res = await execute_research_market(payload)
    print(f"[TIMING] request=/api/research/market total={time.perf_counter() - t0:.2f}s", flush=True)
    return res


@router.post("/financial-check", response_model=FinancialCheckOutput)
async def api_financial_check(payload: FinancialCheckInput) -> FinancialCheckOutput:
    """Compute pure-Python monthly projections, burn, runway, break-even, and flags."""
    t0 = time.perf_counter()
    res = execute_financial_check(payload)
    print(f"[TIMING] request=/api/research/financial-check total={time.perf_counter() - t0:.2f}s", flush=True)
    return res
