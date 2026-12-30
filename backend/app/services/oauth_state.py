"""One-time OAuth transactions.

`state` is a random value. What it stands for (user, provider, browser, PKCE verifier) stays on the server
and is removed by the first callback that presents it, so it cannot be replayed.
Kept in PostgreSQL when persistent storage is on, otherwise in memory.
"""

import base64
import hashlib
import secrets
import threading
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select

from app.models.calendar_connection import OAuthTransaction
from app.services.token_store import SqlTokenStore, get_token_store

STATE_TTL_SECONDS = 600


@dataclass(frozen=True)
class Transaction:
    user_id: str
    provider: str
    browser_hash: str
    code_verifier: str
    expires_at: datetime


_memory: dict[str, Transaction] = {}
_lock = threading.Lock()


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _challenge(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")


def _now() -> datetime:
    return datetime.now(UTC)


def begin(user_id: str, provider: str, browser: str) -> tuple[str, str]:
    """Returns (state, S256 code challenge)."""
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(64)
    item = Transaction(user_id, provider, _hash(browser), verifier, _now() + timedelta(seconds=STATE_TTL_SECONDS))
    store = get_token_store()
    if isinstance(store, SqlTokenStore):
        with store.session() as session:
            session.execute(delete(OAuthTransaction).where(OAuthTransaction.expires_at < _now()))
            session.add(OAuthTransaction(state_hash=_hash(state), **item.__dict__))
            session.commit()
    else:
        with _lock:
            for key in [key for key, old in _memory.items() if old.expires_at < _now()]:
                del _memory[key]
            _memory[_hash(state)] = item
    return state, _challenge(verifier)


def consume(state: str, provider: str, browser: str) -> Transaction | None:
    """The transaction for a valid callback, removed atomically. A wrong browser or provider leaves it intact."""
    key, browser_hash = _hash(state), _hash(browser)
    store = get_token_store()
    if isinstance(store, SqlTokenStore):
        where = (
            OAuthTransaction.state_hash == key,
            OAuthTransaction.provider == provider,
            OAuthTransaction.browser_hash == browser_hash,
        )
        with store.session() as session:
            row = session.scalar(select(OAuthTransaction).where(*where))
            if row is None:
                return None
            item = Transaction(row.user_id, row.provider, row.browser_hash, row.code_verifier, _aware(row.expires_at))
            # Only the request whose DELETE removes the row may use it.
            removed = session.execute(delete(OAuthTransaction).where(*where)).rowcount
            session.commit()
            if removed != 1:
                return None
    else:
        with _lock:
            item = _memory.get(key)
            if item is None or item.provider != provider or item.browser_hash != browser_hash:
                return None
            del _memory[key]
    return item if item.expires_at > _now() else None


def cancel(user_id: str, provider: str) -> None:
    store = get_token_store()
    if isinstance(store, SqlTokenStore):
        with store.session() as session:
            session.execute(
                delete(OAuthTransaction).where(
                    OAuthTransaction.user_id == user_id, OAuthTransaction.provider == provider
                )
            )
            session.commit()
    else:
        with _lock:
            for key in [k for k, v in _memory.items() if (v.user_id, v.provider) == (user_id, provider)]:
                del _memory[key]


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)  # SQLite drops the zone.
