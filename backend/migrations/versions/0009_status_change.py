"""When review last moved each version, and the reason given for a return or withdrawal.
Additive only; versions moved before this read None.

Revision ID: 0009
Revises: 0008
"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"


def upgrade() -> None:
    op.add_column(
        "dataset_versions", sa.Column("status_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("dataset_versions", sa.Column("status_reason", sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column("dataset_versions", "status_reason")
    op.drop_column("dataset_versions", "status_at")
