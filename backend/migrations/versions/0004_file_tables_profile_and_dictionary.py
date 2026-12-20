"""File tables: profile and dictionary

Revision ID: 0004
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0004"
down_revision = "0003"


def upgrade() -> None:
    op.add_column(
        "dataset_files",
        sa.Column(
            "tables",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",  # files uploaded before reading existed
        ),
    )


def downgrade() -> None:
    op.drop_column("dataset_files", "tables")
