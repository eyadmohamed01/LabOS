"""Signed, expiring OAuth `state` values (CSRF protection for the provider redirect)."""

import base64
import hashlib
import hmac
import json
import secrets
import time

from app.core.config import settings

_dev_secret = secrets.token_hex(32)  # Per process. Set OAUTH_STATE_SECRET so states survive restarts.
STATE_TTL_SECONDS = 600


def _key() -> bytes:
    return (settings.oauth_state_secret or _dev_secret).encode()


def _sign(payload: str) -> str:
    return hmac.new(_key(), payload.encode(), hashlib.sha256).hexdigest()


def create_state(user_id: str, provider: str, now: float | None = None) -> str:
    body = {"u": user_id, "p": provider, "n": secrets.token_hex(8), "e": int((now or time.time()) + STATE_TTL_SECONDS)}
    payload = base64.urlsafe_b64encode(json.dumps(body).encode()).decode()
    return f"{payload}.{_sign(payload)}"


def read_state(state: str, now: float | None = None) -> dict | None:
    """Returns {"u": user, "p": provider} for a valid, unexpired state, otherwise None."""
    payload, _, signature = state.partition(".")
    if not payload or not hmac.compare_digest(signature, _sign(payload)):
        return None
    try:
        body = json.loads(base64.urlsafe_b64decode(payload.encode()))
    except ValueError:
        return None
    if body.get("e", 0) < (now or time.time()):
        return None
    return body
