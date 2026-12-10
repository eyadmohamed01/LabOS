from alembic import context
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.core.database import create_db_engine
from app.models.base import Base
from app.models import workspace  # noqa: F401

if not settings.database_url:
    raise RuntimeError("DATABASE_URL is required for migrations")
url = make_url(settings.database_url)
if url.drivername != "postgresql+psycopg":
    raise RuntimeError("migrations require the postgresql+psycopg driver")

options = {"target_metadata": Base.metadata, "include_schemas": True}
if context.is_offline_mode():
    context.configure(url=url, literal_binds=True, **options)
    with context.begin_transaction():
        context.run_migrations()
else:
    with create_db_engine().connect() as connection:
        context.configure(connection=connection, **options)
        with context.begin_transaction():
            context.run_migrations()
