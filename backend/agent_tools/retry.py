from __future__ import annotations

import asyncio
import logging
import random
from collections.abc import Awaitable, Callable
from typing import TypeVar

import httpx

logger = logging.getLogger(__name__)

T = TypeVar("T")

RETRYABLE_HTTP_STATUS_CODES = frozenset({408, 429, 500, 502, 503, 504})


class RetryableToolError(Exception):
    """Raised for transient failures (rate limits, timeouts, 5xx) that can be retried."""

    def __init__(self, message: str, retry_after: float | None = None) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class NonRetryableToolError(Exception):
    """Raised for permanent failures (missing keys, 401/403/400) that should not retry."""


def _extract_retry_after(exc: Exception) -> float | None:
    """Parse Retry-After header seconds from an HTTP error if available."""
    if isinstance(exc, RetryableToolError):
        return exc.retry_after
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None)
    if headers and "retry-after" in headers:
        try:
            value = float(headers["retry-after"])
            return max(0.0, value)
        except (TypeError, ValueError):
            return None
    return None


def is_retryable_exception(exc: Exception) -> bool:
    """Determine whether an exception warrants exponential backoff retry."""
    if isinstance(exc, NonRetryableToolError):
        return False
    if isinstance(
        exc,
        (
            RetryableToolError,
            httpx.TimeoutException,
            httpx.NetworkError,
            httpx.RemoteProtocolError,
            asyncio.TimeoutError,
            ConnectionError,
        ),
    ):
        return True

    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code in RETRYABLE_HTTP_STATUS_CODES

    status_code = getattr(exc, "status_code", None)
    if isinstance(status_code, int) and status_code in RETRYABLE_HTTP_STATUS_CODES:
        return True

    cls_name = type(exc).__name__
    return cls_name in {
        "RateLimitError",
        "APITimeoutError",
        "APIConnectionError",
        "InternalServerError",
        "ServiceUnavailableError",
    }


async def with_exponential_backoff(
    coro_factory: Callable[[], Awaitable[T]],
    *,
    max_retries: int = 3,
    base_delay: float = 1.0,
    max_delay: float = 12.0,
    operation_name: str = "external_call",
) -> T:
    """Execute an async operation with exponential backoff and full jitter."""
    last_exc: Exception | None = None

    for attempt in range(max_retries + 1):
        try:
            return await coro_factory()
        except Exception as exc:
            last_exc = exc
            if not is_retryable_exception(exc) or attempt >= max_retries:
                raise

            retry_after = _extract_retry_after(exc)
            exp_delay = min(max_delay, base_delay * (2**attempt))
            jitter = random.uniform(0.0, min(0.75, exp_delay * 0.25))
            delay = min(max_delay, retry_after if retry_after is not None else exp_delay + jitter)

            logger.warning(
                "%s failed (attempt %d/%d): %s. Retrying in %.2fs.",
                operation_name,
                attempt + 1,
                max_retries + 1,
                exc,
                delay,
            )
            await asyncio.sleep(delay)

    assert last_exc is not None
    raise last_exc
