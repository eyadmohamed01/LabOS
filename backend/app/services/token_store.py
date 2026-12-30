"""Where calendar OAuth tokens live.

- With DATABASE_URL set, tokens go into the `calendar_connections` table (see app/migrations). This needs a
  valid TOKEN_ENCRYPTION_KEY: without one nothing is stored and calendars cannot be connected.
- Without DATABASE_URL, an in-memory store is used: fine for development, lost on restart.
Generate a key with: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

Two kinds of write, on purpose:
- save_consent: the person just signed in at the provider. Creates or replaces the connection.
- save_refresh: a token refresh. Applies only if the connection is unchanged since it was read, so it can
  never restore a disconnected account or overwrite a newly connected one.
"""

import logging
import threading
import uuid
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from typing import Protocol

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.models.calendar_connection import CalendarConnection

logger = logging.getLogger("uvicorn.error")

KEY_PROBLEM = "Calendar connections need a valid TOKEN_ENCRYPTION_KEY on the server."


class PersistenceDisabled(RuntimeError):
    pass


@dataclass(frozen=True)
class Tokens:
    access_token: str
    refresh_token: str
    expires_at: datetime
    scope: str = ""
    account_email: str = ""
    account_id: str = ""
    version: str = ""  # Set by the store.


class TokenStore(Protocol):
    def get(self, user_id: str, provider: str) -> Tokens | None: ...
    def save_consent(self, user_id: str, provider: str, tokens: Tokens) -> None: ...
    def save_refresh(self, user_id: str, provider: str, tokens: Tokens, expected_version: str) -> bool: ...
    def delete(self, user_id: str, provider: str) -> None: ...
    def providers(self, user_id: str) -> dict[str, Tokens]: ...


def _fernet() -> Fernet | None:
    if not settings.token_encryption_key:
        return None
    try:
        return Fernet(settings.token_encryption_key.encode())
    except ValueError:
        return None


def persistence_error() -> str | None:
    """Why connections cannot be stored, or None. Only a database needs the key."""
    return KEY_PROBLEM if settings.database_url and _fernet() is None else None


def _merge_consent(previous: Tokens | None, tokens: Tokens) -> Tokens:
    # A provider may omit the refresh token on a repeat consent. Keep the old one only for the SAME account.
    if previous and not tokens.refresh_token and tokens.account_id and previous.account_id == tokens.account_id:
        tokens = replace(tokens, refresh_token=previous.refresh_token)
    return replace(tokens, version=uuid.uuid4().hex)


class MemoryTokenStore:
    def __init__(self) -> None:
        self._data: dict[tuple[str, str], Tokens] = {}
        self._lock = threading.Lock()

    def get(self, user_id: str, provider: str) -> Tokens | None:
        return self._data.get((user_id, provider))

    def save_consent(self, user_id: str, provider: str, tokens: Tokens) -> None:
        with self._lock:
            key = (user_id, provider)
            self._data[key] = _merge_consent(self._data.get(key), tokens)

    def save_refresh(self, user_id: str, provider: str, tokens: Tokens, expected_version: str) -> bool:
        with self._lock:
            current = self._data.get((user_id, provider))
            if current is None or current.version != expected_version:
                return False
            self._data[(user_id, provider)] = replace(tokens, version=uuid.uuid4().hex)
            return True

    def delete(self, user_id: str, provider: str) -> None:
        with self._lock:
            self._data.pop((user_id, provider), None)

    def providers(self, user_id: str) -> dict[str, Tokens]:
        return {provider: tokens for (user, provider), tokens in list(self._data.items()) if user == user_id}


class DisabledTokenStore:
    """A database is configured but there is no usable key: read nothing, write nothing."""

    def get(self, user_id: str, provider: str) -> Tokens | None:
        return None

    def save_consent(self, user_id: str, provider: str, tokens: Tokens) -> None:
        raise PersistenceDisabled(KEY_PROBLEM)

    def save_refresh(self, user_id: str, provider: str, tokens: Tokens, expected_version: str) -> bool:
        return False

    def delete(self, user_id: str, provider: str) -> None:
        return None

    def providers(self, user_id: str) -> dict[str, Tokens]:
        return {}


class SqlTokenStore:
    def __init__(self, factory: sessionmaker[Session]) -> None:
        self._factory = factory
        self._ready = False
        self._migrating = threading.Lock()

    def session(self) -> Session:
        with self._migrating:
            if not self._ready:
                from app.migrations import upgrade

                upgrade(self._factory.kw["bind"])
                self._ready = True
        return self._factory()

    @staticmethod
    def _row_to_tokens(row: CalendarConnection) -> Tokens | None:
        fernet = _fernet()
        try:
            return Tokens(
                access_token=fernet.decrypt(row.access_token.encode()).decode(),
                refresh_token=fernet.decrypt(row.refresh_token.encode()).decode() if row.refresh_token else "",
                expires_at=row.expires_at if row.expires_at.tzinfo else row.expires_at.replace(tzinfo=UTC),
                scope=row.scope,
                account_email=row.account_email,
                account_id=row.account_id,
                version=row.version,
            )
        except InvalidToken:  # Written with another key: the person has to connect again.
            logger.warning("A stored calendar connection cannot be decrypted with the current key.")
            return None

    @staticmethod
    def _values(tokens: Tokens) -> dict:
        fernet = _fernet()
        seal = lambda value: fernet.encrypt(value.encode()).decode() if value else ""  # noqa: E731
        return {
            "access_token": seal(tokens.access_token),
            "refresh_token": seal(tokens.refresh_token),
            "expires_at": tokens.expires_at,
            "scope": tokens.scope,
            "account_email": tokens.account_email,
            "account_id": tokens.account_id,
            "version": tokens.version,
        }

    @staticmethod
    def _where(user_id: str, provider: str):
        return (CalendarConnection.user_id == user_id, CalendarConnection.provider == provider)

    def get(self, user_id: str, provider: str) -> Tokens | None:
        with self.session() as session:
            row = session.scalar(select(CalendarConnection).where(*self._where(user_id, provider)))
            return self._row_to_tokens(row) if row else None

    def save_consent(self, user_id: str, provider: str, tokens: Tokens) -> None:
        for attempt in range(3):
            with self.session() as session:
                row = session.scalar(
                    select(CalendarConnection).where(*self._where(user_id, provider)).with_for_update()
                )
                values = self._values(_merge_consent(self._row_to_tokens(row) if row else None, tokens))
                if row is None:
                    session.add(CalendarConnection(user_id=user_id, provider=provider, **values))
                else:
                    for name, value in values.items():
                        setattr(row, name, value)
                try:
                    session.commit()
                    return
                except IntegrityError:  # Another request inserted first: update that row instead.
                    session.rollback()
                    if attempt == 2:
                        raise

    def save_refresh(self, user_id: str, provider: str, tokens: Tokens, expected_version: str) -> bool:
        with self.session() as session:
            changed = session.execute(
                update(CalendarConnection)
                .where(*self._where(user_id, provider), CalendarConnection.version == expected_version)
                .values(**self._values(replace(tokens, version=uuid.uuid4().hex)))
            ).rowcount
            session.commit()
            return changed == 1

    def delete(self, user_id: str, provider: str) -> None:
        with self.session() as session:
            session.execute(delete(CalendarConnection).where(*self._where(user_id, provider)))
            session.commit()

    def providers(self, user_id: str) -> dict[str, Tokens]:
        with self.session() as session:
            rows = session.scalars(select(CalendarConnection).where(CalendarConnection.user_id == user_id))
            return {row.provider: tokens for row in rows if (tokens := self._row_to_tokens(row))}


_store: TokenStore | None = None


def get_token_store() -> TokenStore:
    global _store
    if _store is None:
        if persistence_error():
            logger.error(KEY_PROBLEM)
            _store = DisabledTokenStore()
        elif settings.database_url:
            from app.core.database import create_db_engine, create_session_factory

            _store = SqlTokenStore(create_session_factory(create_db_engine()))
        else:
            _store = MemoryTokenStore()
    return _store


def set_token_store(store: TokenStore | None) -> None:
    """Tests only."""
    global _store
    _store = store
