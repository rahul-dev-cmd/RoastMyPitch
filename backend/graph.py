import asyncio
import logging
import os
import time
from typing import Dict, List, TypedDict

from dotenv import dotenv_values
from langgraph.graph import END, START, StateGraph
from openai import AsyncOpenAI, OpenAI

from agents import ANALYST_PROMPT, DEVILS_ADVOCATE_PROMPT, SUPPORTER_PROMPT

logger = logging.getLogger("roastmypitch.timing")

env_path = os.path.join(os.path.dirname(__file__), ".env")
NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1"
DEFAULT_NVIDIA_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"
AGENT_MAX_TOKENS = 240
ANALYST_MAX_TOKENS = 420


class DebateState(TypedDict):
    idea: str
    messages: List[Dict]
    devil_response: str
    supporter_response: str
    analyst_response: str
    round: int


def _resolve_nvidia_settings() -> tuple[str, str, dict]:
    config = dotenv_values(env_path)
    nvidia_key = (config.get("NVIDIA_API_KEY") or os.environ.get("NVIDIA_API_KEY") or "").strip()
    if not nvidia_key:
        raise ValueError("NVIDIA_API_KEY is missing. Set it in backend/.env or environment variables.")

    model = (config.get("NVIDIA_MODEL") or os.environ.get("NVIDIA_MODEL") or DEFAULT_NVIDIA_MODEL).strip()
    kwargs = {}
    # Nemotron reasoning models can consume max_tokens in reasoning_content and leave content=None.
    if "nemotron" in model.lower():
        kwargs["extra_body"] = {"chat_template_kwargs": {"enable_thinking": False}}
    return nvidia_key, model, kwargs


def call_llm(system_prompt: str, messages: List[Dict], *, label: str = "agent", max_tokens: int = AGENT_MAX_TOKENS) -> str:
    """Synchronous NVIDIA NIM chat completion with max_tokens cap and timing log."""
    nvidia_key, model, kwargs = _resolve_nvidia_settings()
    full_messages = [{"role": "system", "content": system_prompt}] + messages
    client = OpenAI(base_url=NVIDIA_BASE_URL, api_key=nvidia_key)

    t0 = time.perf_counter()
    response = client.chat.completions.create(
        model=model,
        messages=full_messages,
        max_tokens=max_tokens,
        temperature=0.7,
        **kwargs,
    )
    elapsed = time.perf_counter() - t0
    content = response.choices[0].message.content or ""
    print(f"[TIMING] llm_call agent={label} model={model} duration={elapsed:.2f}s words={len(content.split())}", flush=True)
    return content


async def call_llm_async(system_prompt: str, messages: List[Dict], *, label: str = "agent", max_tokens: int = AGENT_MAX_TOKENS) -> tuple[str, float]:
    """Async NVIDIA NIM chat completion with max_tokens cap and timing log."""
    nvidia_key, model, kwargs = _resolve_nvidia_settings()
    full_messages = [{"role": "system", "content": system_prompt}] + messages
    client = AsyncOpenAI(base_url=NVIDIA_BASE_URL, api_key=nvidia_key)

    t0 = time.perf_counter()
    response = await client.chat.completions.create(
        model=model,
        messages=full_messages,
        max_tokens=max_tokens,
        temperature=0.7,
        **kwargs,
    )
    elapsed = time.perf_counter() - t0
    content = response.choices[0].message.content or ""
    print(f"[TIMING] llm_call agent={label} model={model} duration={elapsed:.2f}s words={len(content.split())}", flush=True)
    return content, elapsed


def devil_node(state: DebateState) -> Dict[str, str]:
    response = call_llm(DEVILS_ADVOCATE_PROMPT, state["messages"], label="devil")
    return {"devil_response": response}


def supporter_node(state: DebateState) -> Dict[str, str]:
    response = call_llm(SUPPORTER_PROMPT, state["messages"], label="supporter")
    return {"supporter_response": response}


def analyst_node(state: DebateState) -> Dict[str, str]:
    messages = state["messages"] + [
        {
            "role": "user",
            "content": (
                "Here are the arguments so far:\n"
                f"[Devil's Advocate]: {state['devil_response']}\n"
                f"[Supporter]: {state['supporter_response']}\n"
                "Now provide your verdict and score."
            ),
        }
    ]
    response = call_llm(ANALYST_PROMPT, messages, label="analyst", max_tokens=ANALYST_MAX_TOKENS)
    return {"analyst_response": response}


async def run_debate_graph_async(state: DebateState) -> tuple[DebateState, Dict[str, float]]:
    """Run independent agents (devil & supporter) concurrently via asyncio.gather, then analyst."""
    t_total = time.perf_counter()

    t_parallel = time.perf_counter()
    (devil_resp, devil_s), (supporter_resp, supporter_s) = await asyncio.gather(
        call_llm_async(DEVILS_ADVOCATE_PROMPT, state["messages"], label="devil"),
        call_llm_async(SUPPORTER_PROMPT, state["messages"], label="supporter"),
    )
    parallel_wall_s = time.perf_counter() - t_parallel

    analyst_messages = state["messages"] + [
        {
            "role": "user",
            "content": (
                "Here are the arguments so far:\n"
                f"[Devil's Advocate]: {devil_resp}\n"
                f"[Supporter]: {supporter_resp}\n"
                "Now provide your verdict and score."
            ),
        }
    ]
    analyst_resp, analyst_s = await call_llm_async(ANALYST_PROMPT, analyst_messages, label="analyst", max_tokens=ANALYST_MAX_TOKENS)

    total_s = time.perf_counter() - t_total
    timings = {
        "devil_s": round(devil_s, 3),
        "supporter_s": round(supporter_s, 3),
        "parallel_stage_wall_s": round(parallel_wall_s, 3),
        "analyst_s": round(analyst_s, 3),
        "debate_total_s": round(total_s, 3),
    }
    print(f"[TIMING] debate_graph parallel_wall={parallel_wall_s:.2f}s analyst={analyst_s:.2f}s total={total_s:.2f}s", flush=True)

    updated: DebateState = {
        **state,
        "devil_response": devil_resp,
        "supporter_response": supporter_resp,
        "analyst_response": analyst_resp,
    }
    return updated, timings


def build_graph():
    graph = StateGraph(DebateState)
    graph.add_node("devil", devil_node)
    graph.add_node("supporter", supporter_node)
    graph.add_node("analyst", analyst_node)
    graph.add_edge(START, "devil")
    graph.add_edge(START, "supporter")
    graph.add_edge("devil", "analyst")
    graph.add_edge("supporter", "analyst")
    graph.add_edge("analyst", END)
    return graph.compile()


debate_graph = build_graph()
