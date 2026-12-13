from langgraph.graph import StateGraph, END
from typing import TypedDict, List, Dict
from openai import OpenAI
import os
from agents import DEVILS_ADVOCATE_PROMPT, SUPPORTER_PROMPT, ANALYST_PROMPT
from dotenv import dotenv_values

env_path = os.path.join(os.path.dirname(__file__), ".env")
NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1"
DEFAULT_NVIDIA_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"

class DebateState(TypedDict):
    idea: str
    messages: List[Dict]        
    devil_response: str
    supporter_response: str
    analyst_response: str
    round: int

def call_llm(system_prompt: str, messages: List[Dict]) -> str:
    """Call NVIDIA NIM chat completions using NVIDIA_API_KEY."""
    config = dotenv_values(env_path)
    full_messages = [{"role": "system", "content": system_prompt}] + messages
    nvidia_key = (config.get("NVIDIA_API_KEY") or os.environ.get("NVIDIA_API_KEY") or "").strip()

    if not nvidia_key:
        raise ValueError("NVIDIA_API_KEY is missing. Set it in backend/.env or environment variables.")

    client = OpenAI(base_url=NVIDIA_BASE_URL, api_key=nvidia_key)
    model = (config.get("NVIDIA_MODEL") or os.environ.get("NVIDIA_MODEL") or DEFAULT_NVIDIA_MODEL).strip()
    kwargs = {}
    # Nemotron reasoning models can consume max_tokens in reasoning_content and leave content=None.
    if "nemotron" in model.lower():
        kwargs["extra_body"] = {"chat_template_kwargs": {"enable_thinking": False}}

    response = client.chat.completions.create(
        model=model,
        messages=full_messages,
        max_tokens=800,
        temperature=0.7,
        **kwargs,
    )
    return response.choices[0].message.content or ""

def devil_node(state: DebateState) -> DebateState:
    messages = state["messages"]
    response = call_llm(DEVILS_ADVOCATE_PROMPT, messages)
    state["devil_response"] = response
    return state

def supporter_node(state: DebateState) -> DebateState:
    # Supporter sees devil's argument too as a user prompt
    messages = state["messages"] + [
        {"role": "user", "content": f"Here is the Roaster's attack. Defend against it:\n[Devil's Advocate]: {state['devil_response']}"}
    ]
    response = call_llm(SUPPORTER_PROMPT, messages)
    state["supporter_response"] = response
    return state

def analyst_node(state: DebateState) -> DebateState:
    # Analyst sees both devil and supporter arguments as a user prompt
    messages = state["messages"] + [
        {"role": "user", "content": f"Here are the arguments so far:\n[Devil's Advocate]: {state['devil_response']}\n[Supporter]: {state['supporter_response']}\nNow provide your verdict and score."}
    ]
    response = call_llm(ANALYST_PROMPT, messages)
    state["analyst_response"] = response
    return state

def build_graph():
    graph = StateGraph(DebateState)
    graph.add_node("devil", devil_node)
    graph.add_node("supporter", supporter_node)
    graph.add_node("analyst", analyst_node)
    graph.set_entry_point("devil")
    graph.add_edge("devil", "supporter")
    graph.add_edge("supporter", "analyst")
    graph.add_edge("analyst", END)
    return graph.compile()

debate_graph = build_graph()