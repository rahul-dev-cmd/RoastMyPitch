from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import List, Dict
import json
import re
import time
import traceback
import uuid
import asyncio
from dotenv import load_dotenv
from graph import debate_graph, DebateState, run_debate_graph_async
from auth_db import init_db, register_user, login_user, save_pitch_interaction, get_user_history, get_all_users, get_all_platform_history, get_db_connection
from fastapi import HTTPException
from agent_tools.router import (
    SummarizeReportRequest,
    generate_sequential_summary,
    router as research_router,
)
from agent_tools.run_tool_agent import run_tool_agent

load_dotenv()

# Initialize local SQLite DB for auth
init_db()

app = FastAPI()
app.include_router(research_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory session store — good enough for hackathon
sessions: Dict[str, List[Dict]] = {}

class StartRequest(BaseModel):
    session_id: str
    idea: str
    uid: str | None = None

class ReplyRequest(BaseModel):
    session_id: str
    message: str
    uid: str | None = None

class AuthRequest(BaseModel):
    email: str
    password: str
    displayName: str = ""

class EvaluateRequest(BaseModel):
    name: str
    tagline: str
    pitch: str

class RedebateRequest(BaseModel):
    name: str
    tagline: str
    pitch: str
    founder_pov: str
    previous_debate: Dict | None = None
    market_report: Dict | None = None
    evidence_report: Dict | None = None
    include_market_report: bool = True

def _build_debate_state(session_id: str, user_message: str, idea: str) -> DebateState:
    if session_id not in sessions:
        sessions[session_id] = []

    sessions[session_id].append({
        "role": "user",
        "content": f"Startup idea: {idea}\n\nFounder says: {user_message}" if not sessions[session_id] else user_message
    })

    return {
        "idea": idea,
        "messages": sessions[session_id],
        "devil_response": "",
        "supporter_response": "",
        "analyst_response": "",
        "round": len([m for m in sessions[session_id] if m["role"] == "user"]),
    }

def run_debate(session_id: str, user_message: str, idea: str):
    """Run all 3 agents synchronously (for CLI/test compatibility)."""
    state = _build_debate_state(session_id, user_message, idea)
    result = debate_graph.invoke(state)
    sessions[session_id].append({
        "role": "assistant",
        "content": f"[Devil's Advocate]: {result['devil_response']}\n[Supporter]: {result['supporter_response']}\n[Analyst]: {result['analyst_response']}"
    })
    return result

async def run_debate_async(session_id: str, user_message: str, idea: str):
    """Run independent agents concurrently via asyncio.gather, then analyst."""
    state = _build_debate_state(session_id, user_message, idea)
    result, timings = await run_debate_graph_async(state)
    sessions[session_id].append({
        "role": "assistant",
        "content": f"[Devil's Advocate]: {result['devil_response']}\n[Supporter]: {result['supporter_response']}\n[Analyst]: {result['analyst_response']}"
    })
    return result, timings

@app.post("/start")
async def start_debate(req: StartRequest):
    """First message — founder submits their idea."""
    async def stream():
        t_req = time.perf_counter()
        try:
            result, _timings = await run_debate_async(
                req.session_id, req.idea, req.idea
            )
            yield f"data: {json.dumps({'agent': 'devil', 'content': result['devil_response']})}\n\n"
            await asyncio.sleep(0.1)
            yield f"data: {json.dumps({'agent': 'supporter', 'content': result['supporter_response']})}\n\n"
            await asyncio.sleep(0.1)
            yield f"data: {json.dumps({'agent': 'analyst', 'content': result['analyst_response']})}\n\n"
            
            # Save to DB if logged in
            if getattr(req, 'uid', None):
                messages_to_save = [
                    {"role": "user", "content": req.idea},
                    {"role": "ROASTER", "content": result['devil_response']},
                    {"role": "DEFENDER", "content": result['supporter_response']},
                    {"role": "JUDGE", "content": result['analyst_response']}
                ]
                save_pitch_interaction(req.uid, req.session_id, req.idea, messages_to_save)
                
            yield f"data: {json.dumps({'agent': 'done'})}\n\n"
            print(f"[TIMING] request=/start total={time.perf_counter() - t_req:.2f}s", flush=True)
        except Exception as e:
            error_msg = f"{type(e).__name__}: {str(e)}"
            print(f"ERROR in /start stream: {error_msg}")
            traceback.print_exc()
            yield f"data: {json.dumps({'agent': 'error', 'content': error_msg})}\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream")

@app.post("/reply")
async def reply_to_debate(req: ReplyRequest):
    """Founder pushes back — agents respond to their defence."""
    # Retrieve idea from session history
    history = sessions.get(req.session_id, [])
    idea = history[0]["content"].replace("Startup idea: ", "").split("\n")[0] if history else ""

    async def stream():
        t_req = time.perf_counter()
        try:
            result, _timings = await run_debate_async(
                req.session_id, req.message, idea
            )
            yield f"data: {json.dumps({'agent': 'devil', 'content': result['devil_response']})}\n\n"
            await asyncio.sleep(0.1)
            yield f"data: {json.dumps({'agent': 'supporter', 'content': result['supporter_response']})}\n\n"
            await asyncio.sleep(0.1)
            yield f"data: {json.dumps({'agent': 'analyst', 'content': result['analyst_response']})}\n\n"
            
            # Save to DB if logged in
            if getattr(req, 'uid', None):
                messages_to_save = [
                    {"role": "user", "content": req.message},
                    {"role": "ROASTER", "content": result['devil_response']},
                    {"role": "DEFENDER", "content": result['supporter_response']},
                    {"role": "JUDGE", "content": result['analyst_response']}
                ]
                save_pitch_interaction(req.uid, req.session_id, idea, messages_to_save)

            yield f"data: {json.dumps({'agent': 'done'})}\n\n"
            print(f"[TIMING] request=/reply total={time.perf_counter() - t_req:.2f}s", flush=True)
        except Exception as e:
            error_msg = f"{type(e).__name__}: {str(e)}"
            print(f"ERROR in /reply stream: {error_msg}")
            traceback.print_exc()
            yield f"data: {json.dumps({'agent': 'error', 'content': error_msg})}\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream")

@app.get("/health")
def health():
    return {"status": "ok"}

def _first_sentence(text: str) -> str:
    """Extract the first concise sentence from an agent response."""
    cleaned = re.sub(r"\*\*|__", "", text or "").strip()
    for part in re.split(r"(?<=[.!?])\s+", cleaned):
        part = part.strip(" -*\n\r\t")
        if len(part) >= 20:
            return part[:160].rstrip(" ,;:")
    return cleaned[:160].strip()

def _parse_structured_evaluation(result: Dict) -> Dict:
    """Convert raw 3-agent LangGraph debate output into structured dashboard payload."""
    devil = result.get("devil_response", "")
    supporter = result.get("supporter_response", "")
    analyst = result.get("analyst_response", "")

    score_match = re.search(r"FINAL SCORE:\s*(\d+)\s*/\s*100", analyst, re.IGNORECASE)
    score = max(0, min(100, int(score_match.group(1)))) if score_match else 0

    if score >= 80:
        verdict, verdict_subtitle = "Investor Ready", "Strong fundamentals and moat"
    elif score >= 65:
        verdict, verdict_subtitle = "Strong Potential", "With key improvements"
    elif score >= 45:
        verdict, verdict_subtitle = "Early Signal", "Validate core assumptions"
    else:
        verdict, verdict_subtitle = "Needs Rework", "Address core market risks first"

    patterns = [
        ("opportunity", r"(?:^|\n)\s*[-*•]?\s*(?:✓|✔|✅)\s*\*?\*?\s*(.+)"),
        ("risk", r"(?:^|\n)\s*[-*•]?\s*(?:✗|✖|×|✘)\s*\*?\*?\s*(.+)"),
        ("action", r"(?:^|\n)\s*[-*•]?\s*(?:→|->|➜)\s*\*?\*?\s*(.+)"),
    ]
    fallbacks = {
        "opportunity": _first_sentence(supporter),
        "risk": _first_sentence(devil),
        "action": _first_sentence(analyst),
    }

    insights = []
    for kind, pattern in patterns:
        match = re.search(pattern, analyst)
        text = re.sub(r"\*\*|__", "", match.group(1)).strip() if match else fallbacks[kind]
        if text:
            insights.append({"type": kind, "text": text})

    word_count = len(f"{devil} {supporter} {analyst}".split())
    read_time = max(3, min(12, round(word_count / 160)))

    return {
        "score": score,
        "verdict": verdict,
        "verdictSubtitle": verdict_subtitle,
        "readTimeMinutes": read_time,
        "insights": insights,
        "debate": {
            "devilsAdvocate": devil,
            "supporter": supporter,
            "analyst": analyst,
        },
    }

@app.post("/evaluate")
async def evaluate_pitch(req: EvaluateRequest):
    """Run the 3-agent LangGraph debate and return structured JSON for the dashboard."""
    if not req.name.strip() or not req.tagline.strip() or not req.pitch.strip():
        raise HTTPException(status_code=400, detail="Name, tagline, and pitch are required.")

    t_req = time.perf_counter()
    idea_prompt = f"Startup Name: {req.name.strip()}\nOne-line Pitch: {req.tagline.strip()}\n\nDetails:\n{req.pitch.strip()}"
    session_id = f"eval_{uuid.uuid4().hex[:12]}"
    try:
        result, timings = await run_debate_async(session_id, idea_prompt, idea_prompt)
        structured = _parse_structured_evaluation(result)
        total_s = time.perf_counter() - t_req
        timings["request_total_s"] = round(total_s, 3)
        structured["timings"] = timings
        print(f"[TIMING] request=/evaluate total={total_s:.2f}s breakdown={timings}", flush=True)
        return structured
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

def _format_evidence_brief(evidence_report: Dict | None, market_report: Dict | None) -> str:
    """Format grounded market and tool evidence into concise prompt context for re-debate."""
    lines: List[str] = []
    if evidence_report:
        if evidence_report.get("agent_summary"):
            lines.append(f"Research Summary: {evidence_report['agent_summary']}")
        for m in evidence_report.get("market_research") or []:
            for f in (m.get("findings") or [])[:3]:
                lines.append(f"- Market Signal: {f.get('finding', '')} (Source: {f.get('source_url', '')})")
        for c in evidence_report.get("competitor_research") or []:
            for comp in (c.get("competitors") or [])[:4]:
                lines.append(f"- Competitor: {comp.get('name', '')} — {comp.get('description', '')} ({comp.get('source_url', '')})")
        for fc in evidence_report.get("financial_checks") or []:
            if fc.get("runway_status"):
                lines.append(f"- Financial Model: {fc['runway_status']}")
            for flag in fc.get("flags") or []:
                lines.append(f"- Financial Flag: {flag}")
    elif market_report:
        for f in (market_report.get("findings") or [])[:4]:
            lines.append(f"- Market Signal ({market_report.get('industry', '')}, {market_report.get('region', 'Global')}): {f.get('finding', '')} (Source: {f.get('source_url', '')})")
    return "\n".join(lines).strip()

@app.post("/redebate")
async def redebate_with_market_and_pov(req: RedebateRequest):
    """Re-run the 3-agent debate incorporating the market/evidence report and founder POV."""
    if not req.founder_pov.strip():
        raise HTTPException(status_code=400, detail="Founder point of view is required.")

    t_req = time.perf_counter()
    idea_prompt = (
        f"Startup Name: {req.name.strip()}\n"
        f"One-line Pitch: {req.tagline.strip()}\n\n"
        f"Details:\n{req.pitch.strip()}"
    )

    evidence_report = req.evidence_report
    market_report = req.market_report

    try:
        tool_agent_s = 0.0
        if req.include_market_report and not evidence_report and not market_report:
            t_tools = time.perf_counter()
            report_obj = await run_tool_agent(idea_prompt, max_steps=3)
            evidence_report = report_obj.model_dump()
            tool_agent_s = time.perf_counter() - t_tools

        evidence_brief = (
            _format_evidence_brief(evidence_report, market_report)
            if req.include_market_report
            else ""
        )

        debate_messages: List[Dict] = [
            {
                "role": "user",
                "content": (
                    f"{idea_prompt}\n\nGrounded Market & Evidence Report:\n{evidence_brief}"
                    if evidence_brief
                    else idea_prompt
                ),
            }
        ]
        if req.previous_debate:
            prev_devil = req.previous_debate.get("devilsAdvocate", "")
            prev_supporter = req.previous_debate.get("supporter", "")
            prev_analyst = req.previous_debate.get("analyst", "")
            if prev_devil or prev_supporter or prev_analyst:
                debate_messages.append({
                    "role": "assistant",
                    "content": (
                        f"[Devil's Advocate]: {prev_devil}\n"
                        f"[Supporter]: {prev_supporter}\n"
                        f"[Analyst]: {prev_analyst}"
                    ),
                })

        debate_messages.append({
            "role": "user",
            "content": (
                f"Founder's Point of View (Why this idea is worth building): {req.founder_pov.strip()}\n\n"
                "Re-debate this startup carefully. Weigh the founder's point of view against the "
                "grounded market report, competitors, and execution risks, and provide an updated verdict and FINAL SCORE: X/100."
            ),
        })

        state: DebateState = {
            "idea": idea_prompt,
            "messages": debate_messages,
            "devil_response": "",
            "supporter_response": "",
            "analyst_response": "",
            "round": 2,
        }
        result, debate_timings = await run_debate_graph_async(state)
        structured = _parse_structured_evaluation(result)

        t_sum = time.perf_counter()
        seq_summary = await generate_sequential_summary(
            SummarizeReportRequest(
                pitch_text=idea_prompt,
                evidence_report=evidence_report,
                market_research=market_report,
                debate=structured["debate"],
                founder_pov=req.founder_pov.strip(),
            )
        )
        summary_s = time.perf_counter() - t_sum

        total_s = time.perf_counter() - t_req
        timings = {
            "tool_agent_s": round(tool_agent_s, 3),
            **debate_timings,
            "summary_s": round(summary_s, 3),
            "request_total_s": round(total_s, 3),
        }
        print(f"[TIMING] request=/redebate total={total_s:.2f}s breakdown={timings}", flush=True)

        structured["founderPov"] = req.founder_pov.strip()
        structured["marketGrounded"] = bool(evidence_brief)
        structured["evidenceReport"] = evidence_report
        structured["sequentialSummary"] = seq_summary.model_dump()
        structured["timings"] = timings
        return structured
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/auth/register")
def register(req: AuthRequest):
    if not req.email or not req.password or not req.displayName:
        raise HTTPException(status_code=400, detail="Missing fields")
    user = register_user(req.email, req.displayName, req.password)
    if not user:
        raise HTTPException(status_code=400, detail="Email already registered")
    return user

@app.post("/auth/login")
def login(req: AuthRequest):
    if not req.email or not req.password:
        raise HTTPException(status_code=400, detail="Missing fields")
    user = login_user(req.email, req.password)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return user

@app.get("/api/history/{uid}")
def history(uid: str):
    return get_user_history(uid)

@app.get("/api/admin/users")
def admin_users(uid: str):
    conn = get_db_connection()
    c = conn.cursor()
    c.execute('SELECT email FROM users WHERE uid=?', (uid,))
    user = c.fetchone()
    conn.close()
    if not user or user["email"] != 'kumari.nikita121002@gmail.com':
        raise HTTPException(status_code=403, detail="Forbidden")
    return get_all_users()

@app.get("/api/admin/history")
def admin_history(uid: str):
    conn = get_db_connection()
    c = conn.cursor()
    c.execute('SELECT email FROM users WHERE uid=?', (uid,))
    user = c.fetchone()
    conn.close()
    if not user or user["email"] != 'kumari.nikita121002@gmail.com':
        raise HTTPException(status_code=403, detail="Forbidden")
    return get_all_platform_history()
