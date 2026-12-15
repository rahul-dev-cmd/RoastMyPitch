from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Annotated, Any, Literal, TypedDict

from langchain_core.messages import (
    AIMessage,
    BaseMessage,
    HumanMessage,
    SystemMessage,
    ToolMessage,
)
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages

from .config import AgentToolsConfig, get_config, get_llm
from .retry import with_exponential_backoff
from .schemas import (
    NO_EVIDENCE_MESSAGE,
    CompetitorResearchOutput,
    EvidenceReport,
    FinancialCheckOutput,
    MarketResearchOutput,
    ToolErrorRecord,
    WebSearchOutput,
)
from .tools import ALL_TOOLS, TOOL_INPUT_SCHEMAS, validate_and_execute_tool

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are a startup pitch fact-checker with access to verification tools.
Read the founder's pitch and call the appropriate tools to gather real evidence:
1. Always call `research_competitors` with a concise description of what the startup builds.
2. Always call `research_market` with the startup's industry and target region.
3. Call `financial_check` ONLY if the pitch mentions numbers such as monthly revenue, costs, growth rate, projection months, or cash reserve. Pass `growth_rate` as a percentage number (e.g., 25 for 25% per month).
4. Call `web_search` only for specific factual claims not covered above.

Rules:
- Never invent competitors, market statistics, or URLs.
- After receiving tool results, write a brief factual summary strictly under 150 words citing ONLY returned tool outputs and explicitly noting any 'unsupported / no evidence found' gaps.
"""

CORRECTIVE_NO_TOOLS_PROMPT = (
    "You did not call any verification tools. Call at least `research_competitors` "
    "and `research_market` (plus `financial_check` if the pitch has numbers) using "
    "valid flat JSON arguments."
)


class ToolAgentState(TypedDict):
    """Self-contained LangGraph state for Stage 1 tool execution.

    Keep this separate from backend/graph.py DebateState during Stage 1.
    """

    pitch_text: str
    messages: Annotated[list[BaseMessage], add_messages]
    tool_results: list[dict[str, Any]]
    errors: list[dict[str, Any]]
    retry_count: int
    step_count: int
    max_steps: int
    needs_retry: bool
    evidence_report: dict[str, Any] | None


def _build_corrective_hint(errors: list[ToolErrorRecord]) -> str:
    valid_list = ", ".join(sorted(TOOL_INPUT_SCHEMAS.keys()))
    details = "; ".join(f"{err.tool_name}: {err.message}" for err in errors)
    return (
        f"Your previous tool call was invalid ({details}). "
        f"Retry once using only valid tools ({valid_list}) with exact flat arguments."
    )


async def _call_model_node(state: ToolAgentState) -> dict[str, Any]:
    """Invoke the tool-bound NVIDIA NIM model with exponential backoff."""
    cfg: AgentToolsConfig = get_config()
    messages = list(state["messages"])

    if not messages:
        messages = [
            SystemMessage(content=SYSTEM_PROMPT),
            HumanMessage(content=f"Verify this startup pitch:\n\n{state['pitch_text']}"),
        ]

    try:
        llm = get_llm(cfg)
        llm_with_tools = llm.bind_tools(ALL_TOOLS)
        t0 = time.perf_counter()
        response = await with_exponential_backoff(
            lambda: llm_with_tools.ainvoke(messages),
            max_retries=cfg.max_retries,
            base_delay=cfg.retry_base_delay_seconds,
            max_delay=cfg.retry_max_delay_seconds,
            operation_name="nvidia_nim_tool_call",
        )
        print(f"[TIMING] llm_call agent=tool_agent step={state['step_count'] + 1} duration={time.perf_counter() - t0:.2f}s", flush=True)
    except Exception as exc:
        logger.error("LLM call failed in run_tool_agent: %s", exc)
        err = ToolErrorRecord(
            tool_name="llm",
            error_type="llm_api_error",
            message=f"Model request failed after retries: {exc}",
        )
        return {
            "messages": [AIMessage(content="")],
            "errors": [*state["errors"], err.model_dump()],
            "step_count": state["step_count"] + 1,
            "needs_retry": False,
        }

    new_messages: list[BaseMessage] = []
    if not state["messages"]:
        new_messages.extend(messages)
    new_messages.append(response)

    return {
        "messages": new_messages,
        "step_count": state["step_count"] + 1,
        "needs_retry": False,
    }


async def _execute_tools_node(state: ToolAgentState) -> dict[str, Any]:
    """Validate and execute all tool calls emitted by the model."""
    last_msg = state["messages"][-1]
    if not isinstance(last_msg, AIMessage):
        return {"needs_retry": False}

    tool_calls = list(getattr(last_msg, "tool_calls", None) or [])
    invalid_tool_calls = list(getattr(last_msg, "invalid_tool_calls", None) or [])

    new_messages: list[BaseMessage] = []
    new_results: list[dict[str, Any]] = []
    new_errors: list[ToolErrorRecord] = []

    async def _run_one(tc: dict[str, Any]) -> tuple[dict[str, Any], bool, Any, ToolErrorRecord | None]:
        name = str(tc.get("name") or "")
        args = tc.get("args")
        ok, output, err = await validate_and_execute_tool(name, args)
        return tc, ok, output, err

    executed = await asyncio.gather(*(_run_one(tc) for tc in tool_calls))

    for tc, ok, output, err in executed:
        call_id = str(tc.get("id") or "call_unknown")
        name = str(tc.get("name") or "unknown")

        if ok and output is not None:
            payload = output.model_dump()
            new_results.append({"tool_name": name, "output": payload})
            new_messages.append(
                ToolMessage(
                    tool_call_id=call_id,
                    name=name,
                    content=json.dumps(payload),
                )
            )
            if payload.get("status") == "error":
                new_errors.append(
                    ToolErrorRecord(
                        tool_name=name,
                        error_type="tool_runtime_error",
                        message=str(payload.get("message") or "Tool returned error status."),
                        raw_args=tc.get("args") if isinstance(tc.get("args"), dict) else None,
                    )
                )
        else:
            assert err is not None
            new_errors.append(err)
            new_messages.append(
                ToolMessage(
                    tool_call_id=call_id,
                    name=name,
                    content=json.dumps(
                        {
                            "status": "error",
                            "error_type": err.error_type,
                            "message": err.message,
                        }
                    ),
                )
            )

    for itc in invalid_tool_calls:
        itc_name = str(itc.get("name") or "unknown")
        itc_err = str(itc.get("error") or "Malformed tool call payload.")
        new_errors.append(
            ToolErrorRecord(
                tool_name=itc_name,
                error_type="malformed_tool_call",
                message=itc_err,
            )
        )

    correctable_errors = [
        e
        for e in new_errors
        if e.error_type in {"malformed_tool_call", "unknown_tool", "malformed_arguments", "validation_error"}
    ]
    retry_count = state["retry_count"]
    needs_retry = False

    if correctable_errors and retry_count < 1:
        retry_count += 1
        needs_retry = True
        new_messages.append(HumanMessage(content=_build_corrective_hint(correctable_errors)))

    return {
        "messages": new_messages,
        "tool_results": [*state["tool_results"], *new_results],
        "errors": [*state["errors"], *(e.model_dump() for e in new_errors)],
        "retry_count": retry_count,
        "needs_retry": needs_retry,
    }


async def _retry_missing_tools_node(state: ToolAgentState) -> dict[str, Any]:
    """Retry once if the model returned empty text or skipped tool calling on step 1."""
    return {
        "messages": [HumanMessage(content=CORRECTIVE_NO_TOOLS_PROMPT)],
        "retry_count": state["retry_count"] + 1,
        "needs_retry": False,
    }


def _route_after_model(
    state: ToolAgentState,
) -> Literal["execute_tools", "retry_missing_tools", "compile_report"]:
    if not state["messages"]:
        return "compile_report"

    if state["errors"] and state["errors"][-1].get("error_type") == "llm_api_error":
        return "compile_report"

    last_msg = state["messages"][-1]
    if not isinstance(last_msg, AIMessage):
        return "compile_report"

    tool_calls = getattr(last_msg, "tool_calls", None) or []
    invalid_tool_calls = getattr(last_msg, "invalid_tool_calls", None) or []

    if tool_calls or invalid_tool_calls:
        return "execute_tools"

    if not state["tool_results"] and state["retry_count"] < 1:
        return "retry_missing_tools"

    return "compile_report"


def _route_after_tools(state: ToolAgentState) -> Literal["call_model", "compile_report"]:
    if state["needs_retry"]:
        return "call_model"

    if state["retry_count"] >= 1 and not state["tool_results"]:
        return "compile_report"

    if state["step_count"] >= state["max_steps"]:
        return "compile_report"

    return "call_model"


async def _compile_report_node(state: ToolAgentState) -> dict[str, Any]:
    """Assemble a strictly-typed EvidenceReport from collected tool outputs."""
    web_searches: list[WebSearchOutput] = []
    competitor_research: list[CompetitorResearchOutput] = []
    market_research: list[MarketResearchOutput] = []
    financial_checks: list[FinancialCheckOutput] = []
    tools_called: list[str] = []
    source_urls_set: list[str] = []
    unsupported_gaps: list[str] = []

    def _add_url(url: str) -> None:
        if url and url not in source_urls_set:
            source_urls_set.append(url)

    for entry in state["tool_results"]:
        tname = entry["tool_name"]
        raw = entry["output"]
        tools_called.append(tname)

        if tname == "web_search":
            parsed_ws = WebSearchOutput.model_validate(raw)
            web_searches.append(parsed_ws)
            for item in parsed_ws.results:
                _add_url(item.url)
            if parsed_ws.status == "unsupported_no_evidence":
                unsupported_gaps.append(
                    f"web_search('{parsed_ws.query}'): {NO_EVIDENCE_MESSAGE}"
                )

        elif tname == "research_competitors":
            parsed_comp = CompetitorResearchOutput.model_validate(raw)
            competitor_research.append(parsed_comp)
            for comp in parsed_comp.competitors:
                _add_url(comp.source_url)
            if parsed_comp.status == "unsupported_no_evidence":
                unsupported_gaps.append(
                    f"research_competitors: {NO_EVIDENCE_MESSAGE}"
                )

        elif tname == "research_market":
            parsed_mkt = MarketResearchOutput.model_validate(raw)
            market_research.append(parsed_mkt)
            for finding in parsed_mkt.findings:
                _add_url(finding.source_url)
            if parsed_mkt.status == "unsupported_no_evidence":
                unsupported_gaps.append(
                    f"research_market('{parsed_mkt.industry}', '{parsed_mkt.region}'): {NO_EVIDENCE_MESSAGE}"
                )

        elif tname == "financial_check":
            parsed_fin = FinancialCheckOutput.model_validate(raw)
            financial_checks.append(parsed_fin)

    errors = [ToolErrorRecord.model_validate(e) for e in state["errors"]]

    if not tools_called and not errors:
        errors.append(
            ToolErrorRecord(
                tool_name="agent",
                error_type="no_tool_calls_emitted",
                message="Model returned no valid tool calls after retry.",
            )
        )

    agent_summary = ""
    for msg in reversed(state["messages"]):
        if isinstance(msg, AIMessage) and isinstance(msg.content, str) and msg.content.strip():
            agent_summary = msg.content.strip()
            break

    if not agent_summary:
        agent_summary = (
            f"Executed {len(tools_called)} tool call(s) with "
            f"{len(source_urls_set)} grounded source URL(s) and {len(errors)} error(s)."
        )

    if tools_called and not errors:
        status: Literal["ok", "partial", "error"] = "ok"
    elif tools_called and errors:
        status = "partial"
    else:
        status = "error"

    report = EvidenceReport(
        pitch_text=state["pitch_text"],
        status=status,
        tools_called=tools_called,
        web_searches=web_searches,
        competitor_research=competitor_research,
        market_research=market_research,
        financial_checks=financial_checks,
        source_urls=source_urls_set,
        unsupported_gaps=unsupported_gaps,
        errors=errors,
        agent_summary=agent_summary,
    )

    return {"evidence_report": report.model_dump()}


def build_tool_agent_graph():
    """Build and compile the standalone Stage 1 LangGraph tool-calling workflow."""
    graph = StateGraph(ToolAgentState)
    graph.add_node("call_model", _call_model_node)
    graph.add_node("execute_tools", _execute_tools_node)
    graph.add_node("retry_missing_tools", _retry_missing_tools_node)
    graph.add_node("compile_report", _compile_report_node)

    graph.add_edge(START, "call_model")
    graph.add_conditional_edges(
        "call_model",
        _route_after_model,
        {
            "execute_tools": "execute_tools",
            "retry_missing_tools": "retry_missing_tools",
            "compile_report": "compile_report",
        },
    )
    graph.add_conditional_edges(
        "execute_tools",
        _route_after_tools,
        {
            "call_model": "call_model",
            "compile_report": "compile_report",
        },
    )
    graph.add_edge("retry_missing_tools", "call_model")
    graph.add_edge("compile_report", END)
    return graph.compile()


_COMPILED_TOOL_GRAPH = build_tool_agent_graph()


async def tool_agent_node(state: ToolAgentState) -> dict[str, Any]:
    """Reusable async LangGraph node wrapper that runs the tool graph and returns evidence_report."""
    result = await _COMPILED_TOOL_GRAPH.ainvoke(state)
    return {
        "tool_results": result.get("tool_results", []),
        "errors": result.get("errors", []),
        "evidence_report": result.get("evidence_report"),
    }


async def run_tool_agent(pitch_text: str, *, max_steps: int = 3) -> EvidenceReport:
    """Run the end-to-end tool-calling agent for a startup pitch and return EvidenceReport."""
    cleaned = pitch_text.strip()
    if not cleaned:
        return EvidenceReport(
            pitch_text=pitch_text,
            status="error",
            errors=[
                ToolErrorRecord(
                    tool_name="run_tool_agent",
                    error_type="validation_error",
                    message="pitch_text must be a non-empty string.",
                )
            ],
            agent_summary="Empty pitch_text provided.",
        )

    initial_state: ToolAgentState = {
        "pitch_text": cleaned,
        "messages": [],
        "tool_results": [],
        "errors": [],
        "retry_count": 0,
        "step_count": 0,
        "max_steps": max(1, max_steps),
        "needs_retry": False,
        "evidence_report": None,
    }

    t_total = time.perf_counter()
    final_state = await _COMPILED_TOOL_GRAPH.ainvoke(initial_state)
    print(f"[TIMING] run_tool_agent total={time.perf_counter() - t_total:.2f}s steps={final_state.get('step_count', 0)}", flush=True)
    raw_report = final_state.get("evidence_report")
    if not raw_report:
        return EvidenceReport(
            pitch_text=cleaned,
            status="error",
            errors=[
                ToolErrorRecord(
                    tool_name="run_tool_agent",
                    error_type="internal_error",
                    message="Tool graph completed without generating an evidence report.",
                )
            ],
            agent_summary="Failed to compile evidence report.",
        )
    return EvidenceReport.model_validate(raw_report)
