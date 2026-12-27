"""Where calendar OAuth tokens live.

- With DATABASE_URL set, tokens go into the `calendar_connections` table (created on first use).
- Without it, an in-memory store is used: fine for development, lost on restart.
If TOKEN_ENCRYPTION_KEY (a Fernet key) is set, tokens are encrypted before they are written.
Generate one with: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
"""

from dataclasses import dataclass, replace
from datetime import datetime
from typing import Protocol

from cryptography.fernet import Fernet
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.models.base import Base
from app.models.calendar_connection import CalendarConnection


@dataclass(frozen=True)
class Tokens:
    access_token: str
    refresh_token: str
    expires_at: datetime
    scope: str = ""
    account_email: str = ""


class TokenStore(Protocol):
    def get(self, user_id: str, provider: str) -> Tokens | None: ...
    def save(self, user_id: str, provider: str, tokens: Tokens) -> None: ...
    def delete(self, user_id: str, provider: str) -> None: ...
    def providers(self, user_id: str) -> dict[str, Tokens]: ...


def _fernet() -> Fernet | None:
    return Fernet(settings.token_encryption_key.encode()) if settings.token_encryption_key else None


def _seal(value: str) -> str:
    fernet = _fernet()
    return fernet.encrypt(value.encode()).decode() if fernet and value else value


def _open(value: str) -> str:
    fernet = _fernet()
    return fernet.decrypt(value.encode()).decode() if fernet and value else value


class MemoryTokenStore:
    def __init__(self) -> None:
        self._data: dict[tuple[str, str], Tokens] = {}

    def get(self, user_id: str, provider: str) -> Tokens | None:
        return self._data.get((user_id, provider))

    def save(self, user_id: str, provider: str, tokens: Tokens) -> None:
        previous = self._data.get((user_id, provider))
        # Providers only send a refresh token on the first consent: never lose the one we have.
        if previous and not tokens.refresh_token:
            tokens = replace(tokens, refresh_token=previous.refresh_token)
        self._data[(user_id, provider)] = tokens

    def delete(self, user_id: str, provider: str) -> None:
        self._data.pop((user_id, provider), None)

    def providers(self, user_id: str) -> dict[str, Tokens]:
        return {provider: tokens for (user, provider), tokens in self._data.items() if user == user_id}


class SqlTokenStore:
    def __init__(self, factory: sessionmaker[Session]) -> None:
        self._factory = factory
        self._ready = False

    def _session(self) -> Session:
        if not self._ready:  # No migrations in the starter: create the table on first use.
            Base.metadata.create_all(self._factory.kw["bind"], tables=[CalendarConnection.__table__])
            self._ready = True
        return self._factory()

    @staticmethod
    def _row_to_tokens(row: CalendarConnection) -> Tokens:
        return Tokens(
            access_token=_open(row.access_token),
            refresh_token=_open(row.refresh_token),
            expires_at=row.expires_at,
            scope=row.scope,
            account_email=row.account_email,
        )

    def _find(self, session: Session, user_id: str, provider: str) -> CalendarConnection | None:
        return session.scalar(
            select(CalendarConnection).where(
                CalendarConnection.user_id == user_id, CalendarConnection.provider == provider
            )
        )

    def get(self, user_id: str, provider: str) -> Tokens | None:
        with self._session() as session:
            row = self._find(session, user_id, provider)
            return self._row_to_tokens(row) if row else None

    def save(self, user_id: str, provider: str, tokens: Tokens) -> None:
        with self._session() as session:
            row = self._find(session, user_id, provider)
            if row is None:
                row = CalendarConnection(user_id=user_id, provider=provider)
                session.add(row)
            elif not tokens.refresh_token:
                tokens = replace(tokens, refresh_token=_open(row.refresh_token))
            row.access_token = _seal(tokens.access_token)
            row.refresh_token = _seal(tokens.refresh_token)
            row.expires_at = tokens.expires_at
            row.scope = tokens.scope
            row.account_email = tokens.account_email or row.account_email or ""
            session.commit()

    def delete(self, user_id: str, provider: str) -> None:
        with self._session() as session:
            row = self._find(session, user_id, provider)
            if row:
                session.delete(row)
                session.commit()

    def providers(self, user_id: str) -> dict[str, Tokens]:
        with self._session() as session:
            rows = session.scalars(select(CalendarConnection).where(CalendarConnection.user_id == user_id))
            return {row.provider: self._row_to_tokens(row) for row in rows}


_store: TokenStore | None = None


def get_token_store() -> TokenStore:
    global _store
    if _store is None:
        if settings.database_url:
            from app.core.database import create_db_engine, create_session_factory

            _store = SqlTokenStore(create_session_factory(create_db_engine()))
        else:
            _store = MemoryTokenStore()
    return _store


def set_token_store(store: TokenStore | None) -> None:
    """Tests only."""
    global _store
    _store = store
