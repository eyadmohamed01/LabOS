"""One place that creates HTTP clients, so tests can swap in a mock transport."""

import time
from collections.abc import Callable

import httpx

_transport_factory: Callable[[], httpx.BaseTransport | None] = lambda: None


def set_transport_factory(factory: Callable[[], httpx.BaseTransport | None] | None) -> None:
    """Tests only: route every provider call through `factory()` (e.g. httpx.MockTransport)."""
    global _transport_factory
    _transport_factory = factory or (lambda: None)


def client() -> httpx.Client:
    return httpx.Client(timeout=20.0, transport=_transport_factory())


MAX_RETRY_AFTER_SECONDS = 10
sleep = time.sleep  # Tests replace this.


def get_with_retry(session: httpx.Client, url: str, **kwargs) -> httpx.Response:
    """GET that honours Retry-After on 429 / 503, twice at most. Only for reads: writes are never repeated."""
    for _ in range(2):
        response = session.get(url, **kwargs)
        if response.status_code not in (429, 503):
            return response
        header = response.headers.get("retry-after", "1").strip()
        delay = int(header) if header.isdigit() else MAX_RETRY_AFTER_SECONDS + 1
        if delay > MAX_RETRY_AFTER_SECONDS:
            return response
        sleep(delay)
    return session.get(url, **kwargs)
