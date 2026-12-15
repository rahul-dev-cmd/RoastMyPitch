from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI
from pydantic import SecretStr

load_dotenv()

# Single place to swap the LLM model or endpoint across the entire tool layer.
DEFAULT_LLM_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"
DEFAULT_LLM_BASE_URL = "https://integrate.api.nvidia.com/v1"
DEFAULT_TAVILY_BASE_URL = "https://api.tavily.com"


@dataclass(frozen=True)
class AgentToolsConfig:
    """Centralized configuration for LLM and search tool clients."""

    nvidia_api_key: str
    tavily_api_key: str
    llm_model: str = DEFAULT_LLM_MODEL
    llm_base_url: str = DEFAULT_LLM_BASE_URL
    llm_temperature: float = 0.0
    llm_max_tokens: int = 550
    llm_timeout_seconds: float = 45.0
    tavily_base_url: str = DEFAULT_TAVILY_BASE_URL
    tavily_timeout_seconds: float = 20.0
    max_retries: int = 3
    retry_base_delay_seconds: float = 1.0
    retry_max_delay_seconds: float = 12.0


@lru_cache(maxsize=1)
def get_config() -> AgentToolsConfig:
    """Load configuration from environment variables (cached per process)."""
    load_dotenv()
    return AgentToolsConfig(
        nvidia_api_key=os.getenv("NVIDIA_API_KEY", "").strip(),
        tavily_api_key=os.getenv("TAVILY_API_KEY", "").strip(),
        llm_model=os.getenv("NVIDIA_MODEL_NAME", DEFAULT_LLM_MODEL).strip()
        or DEFAULT_LLM_MODEL,
        llm_base_url=os.getenv("NVIDIA_BASE_URL", DEFAULT_LLM_BASE_URL).strip()
        or DEFAULT_LLM_BASE_URL,
        tavily_base_url=os.getenv("TAVILY_BASE_URL", DEFAULT_TAVILY_BASE_URL).strip()
        or DEFAULT_TAVILY_BASE_URL,
    )


def get_llm(
    config: AgentToolsConfig | None = None,
    *,
    temperature: float | None = None,
    max_tokens: int | None = None,
) -> ChatOpenAI:
    """Return an async-capable ChatOpenAI client configured for NVIDIA NIM.

    Internal SDK retries are disabled (max_retries=0) so retry.py handles
    exponential backoff consistently without double-retrying.
    """
    cfg = config or get_config()
    if not cfg.nvidia_api_key:
        raise ValueError("NVIDIA_API_KEY environment variable is not set.")

    return ChatOpenAI(
        model=cfg.llm_model,
        base_url=cfg.llm_base_url,
        api_key=SecretStr(cfg.nvidia_api_key),
        temperature=cfg.llm_temperature if temperature is None else temperature,
        max_tokens=cfg.llm_max_tokens if max_tokens is None else max_tokens,
        timeout=cfg.llm_timeout_seconds,
        max_retries=0,
    )
