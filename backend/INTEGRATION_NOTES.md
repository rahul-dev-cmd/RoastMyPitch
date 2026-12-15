# RoastMyPitch Stage 1 Integration Notes

## Files Added
Place the following inside `backend/`:

- `agent_tools/__init__.py` — public package exports.
- `agent_tools/config.py` — centralized NVIDIA NIM model name (`nvidia/nemotron-3.5-lightning-30b-a3b`), base URL (`https://integrate.api.nvidia.com/v1`), Tavily REST URL, timeouts, retry policy, and `get_llm()`.
- `agent_tools/retry.py` — async exponential backoff + jitter for HTTP 429 rate limits, 5xx responses, and network timeouts.
- `agent_tools/schemas.py` — strict Pydantic v2 input/output models (`extra="forbid"` on inputs) and `EvidenceReport`.
- `agent_tools/tools.py` — async Tavily REST client, 4 `@tool` LangChain/LangGraph tools (`web_search`, `research_competitors`, `research_market`, `financial_check`), and `validate_and_execute_tool()`.
- `agent_tools/run_tool_agent.py` — standalone `ToolAgentState`, LangGraph tool-calling workflow with 1x corrective retry for malformed/empty/wrong tool calls, `tool_agent_node`, and `run_tool_agent(pitch_text)`.
- `test_tools.py` — standalone verification script printing `PASS`/`FAIL` per check.
- `requirements_stage1_additions.txt` — dependencies to merge (deduplicated) into `backend/requirements.txt`.
- `.env.stage1.example` — environment variable reference (do not overwrite `backend/.env`).

## Environment Variables
Add to `backend/.env` (and Render/Railway environment settings):

```env
NVIDIA_API_KEY=nvapi-...
TAVILY_API_KEY=tvly-...
```

To swap models later, update `DEFAULT_LLM_MODEL` in `agent_tools/config.py` or set `NVIDIA_MODEL_NAME` in `.env`.

## Calling from `backend/main.py` (FastAPI / SSE)
`run_tool_agent` is fully async and non-blocking:

```python
from agent_tools import run_tool_agent

@app.post("/research")
async def research_pitch(payload: dict):
    report = await run_tool_agent(payload["idea"])
    return report.model_dump()
```

To call individual tools directly without the LLM:

```python
from agent_tools import (
    FinancialCheckInput,
    ResearchCompetitorsInput,
    execute_financial_check,
    execute_research_competitors,
)

competitors = await execute_research_competitors(
    ResearchCompetitorsInput(startup_description="AI invoice automation for freelancers")
)
financials = execute_financial_check(
    FinancialCheckInput(revenue=5000, costs=15000, growth_rate=35, months=12, starting_cash=80000)
)
```

To bind the tools to your existing NVIDIA `ChatOpenAI` client:

```python
from agent_tools import ALL_TOOLS, get_llm

llm_with_tools = get_llm().bind_tools(ALL_TOOLS)
```

## Merging into `backend/graph.py` (`DebateState`) in Stage 2
Stage 1 intentionally keeps `ToolAgentState` separate. When you are ready to feed verified evidence into `devil_node`, `supporter_node`, and `analyst_node`:

1. Add one optional field to `DebateState` in `backend/graph.py`:
   ```python
   class DebateState(TypedDict):
       idea: str
       messages: List[Dict]
       devil_response: str
       supporter_response: str
       analyst_response: str
       round: int
       evidence_report: dict | None  # <-- merge this field (initialize to None in main.py)
   ```
2. Add an async research node before `devil`:
   ```python
   from agent_tools import run_tool_agent

   async def research_node(state: DebateState) -> dict:
       report = await run_tool_agent(state["idea"])
       return {"evidence_report": report.model_dump()}
   ```
3. Wire `START -> research -> devil -> supporter -> analyst -> END` and switch `debate_graph.invoke(state)` in `backend/main.py` to `await debate_graph.ainvoke(state)` (or `astream_events` for SSE streaming).

## Assumptions & Design Decisions
- **Tavily REST API**: Calls `POST https://api.tavily.com/search` directly with `httpx.AsyncClient` and Bearer token auth rather than a blocking sync SDK, keeping FastAPI event loops non-blocking.
- **Grounded extraction without hallucination**: `research_competitors` and `research_market` build their entries strictly from real Tavily search results and always attach the exact `source_url`. If no results are returned, they emit `status="unsupported_no_evidence"` and `message="unsupported / no evidence found"`.
- **Financial check conventions**:
  - `growth_rate` is interpreted as a monthly percentage (e.g., `20` = 20% MoM) to minimize decimal-vs-percent ambiguity on 3B-active MoE models.
  - Month 1 starts at `revenue` and compounds at `growth_rate` from Month 2 onward against flat baseline `costs` (with an automatic warning flag whenever revenue scales over 5x while costs stay fixed).
  - `starting_cash` is optional (defaults to `0.0`) so calls with only `(revenue, costs, growth_rate, months)` still succeed and report peak capital needed to cover cumulative burn.
- **Small-model tool-call reliability**: Uses `temperature=0.0`, flat Pydantic schemas with `extra="forbid"`, and strictly pairs every `tool_call_id` with a `ToolMessage` before issuing a single corrective retry on invalid, empty, or unknown tool calls.
