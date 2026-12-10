"""Create a PostgreSQL session only when a route requires persistence."""

from collections.abc import Iterator
from functools import lru_cache

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings


def create_db_engine() -> Engine:
    if not settings.database_url:
        raise RuntimeError("DATABASE_URL is not set")
    return create_engine(settings.database_url, pool_pre_ping=True)


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


@lru_cache(maxsize=1)
def _session_factory() -> sessionmaker[Session]:
    return create_session_factory(create_db_engine())


def get_db() -> Iterator[Session]:
    if not settings.database_url:
        raise HTTPException(503, "Workspace data is unavailable")
    with _session_factory()() as session:
        yield session
