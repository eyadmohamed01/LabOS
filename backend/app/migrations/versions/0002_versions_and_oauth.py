"""Account id and write version; OAuth transactions; drop unverified connections.

Revision ID: 0002
"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Rows written so far are keyed by an unverified X-LabOS-User value and may hold plain-text tokens.
    # They cannot be attributed to a Supabase user, so they are removed. People connect again.
    op.execute("DELETE FROM calendar_connections")
    op.add_column("calendar_connections", sa.Column("account_id", sa.String(255), nullable=False, server_default=""))
    op.add_column("calendar_connections", sa.Column("version", sa.String(32), nullable=False, server_default=""))
    op.create_table(
        "oauth_transactions",
        sa.Column("state_hash", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.String(120), nullable=False),
        sa.Column("provider", sa.String(20), nullable=False),
        sa.Column("browser_hash", sa.String(64), nullable=False),
        sa.Column("code_verifier", sa.String(128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_oauth_transactions_user_id", "oauth_transactions", ["user_id"])


def downgrade() -> None:
    op.drop_table("oauth_transactions")
    op.drop_column("calendar_connections", "version")
    op.drop_column("calendar_connections", "account_id")
