"""Database migrations (Alembic). Run on first use of the token store."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import Engine


def upgrade(engine: Engine) -> None:
    config = Config()
    config.set_main_option("script_location", str(Path(__file__).parent))
    with engine.begin() as connection:
        if connection.dialect.name == "postgresql":  # One migrator at a time.
            connection.execute(text("SELECT pg_advisory_xact_lock(727270)"))
        config.attributes["connection"] = connection
        command.upgrade(config, "head")
