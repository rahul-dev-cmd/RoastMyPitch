from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import List, Dict
import json
import re
import traceback
import uuid
import asyncio
from dotenv import load_dotenv
from graph import debate_graph, DebateState
from auth_db import init_db, register_user, login_user, save_pitch_interaction, get_user_history, get_all_users, get_all_platform_history, get_db_connection
from fastapi import HTTPException

load_dotenv()

# Initialize local SQLite DB for auth
init_db()

app = FastAPI()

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

def run_debate(session_id: str, user_message: str, idea: str):
    """Run all 3 agents and yield results as SSE events."""

    # Build message history
    if session_id not in sessions:
        sessions[session_id] = []

    sessions[session_id].append({
        "role": "user",
        "content": f"Startup idea: {idea}\n\nFounder says: {user_message}" if not sessions[session_id] else user_message
    })

    state: DebateState = {
        "idea": idea,
        "messages": sessions[session_id],
        "devil_response": "",
        "supporter_response": "",
        "analyst_response": "",
        "round": len([m for m in sessions[session_id] if m["role"] == "user"]),
    }

    result = debate_graph.invoke(state)

    # Save agent responses to history
    sessions[session_id].append({
        "role": "assistant",
        "content": f"[Devil's Advocate]: {result['devil_response']}\n[Supporter]: {result['supporter_response']}\n[Analyst]: {result['analyst_response']}"
    })

    return result

@app.post("/start")
async def start_debate(req: StartRequest):
    """First message — founder submits their idea."""
    async def stream():
        try:
            result = await asyncio.to_thread(
                run_debate, req.session_id, req.idea, req.idea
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
        try:
            result = await asyncio.to_thread(
                run_debate, req.session_id, req.message, idea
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

    idea_prompt = f"Startup Name: {req.name.strip()}\nOne-line Pitch: {req.tagline.strip()}\n\nDetails:\n{req.pitch.strip()}"
    session_id = f"eval_{uuid.uuid4().hex[:12]}"
    try:
        result = await asyncio.to_thread(run_debate, session_id, idea_prompt, idea_prompt)
        return _parse_structured_evaluation(result)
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