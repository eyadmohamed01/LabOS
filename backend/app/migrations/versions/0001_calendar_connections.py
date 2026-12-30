"""calendar_connections

Revision ID: 0001
"""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("calendar_connections"):
        return  # Created by the earlier create-on-first-use code.
    op.create_table(
        "calendar_connections",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.String(120), nullable=False),
        sa.Column("provider", sa.String(20), nullable=False),
        sa.Column("account_email", sa.String(320), nullable=False),
        sa.Column("access_token", sa.Text, nullable=False),
        sa.Column("refresh_token", sa.Text, nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("scope", sa.Text, nullable=False),
        sa.UniqueConstraint("user_id", "provider", name="uq_calendar_connection_user_provider"),
    )
    op.create_index("ix_calendar_connections_user_id", "calendar_connections", ["user_id"])


def downgrade() -> None:
    op.drop_table("calendar_connections")
