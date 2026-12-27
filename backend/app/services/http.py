"""One place that creates HTTP clients, so tests can swap in a mock transport."""

from collections.abc import Callable

import httpx

_transport_factory: Callable[[], httpx.BaseTransport | None] = lambda: None


def set_transport_factory(factory: Callable[[], httpx.BaseTransport | None] | None) -> None:
    """Tests only: route every provider call through `factory()` (e.g. httpx.MockTransport)."""
    global _transport_factory
    _transport_factory = factory or (lambda: None)


def client() -> httpx.Client:
    return httpx.Client(timeout=20.0, transport=_transport_factory())
