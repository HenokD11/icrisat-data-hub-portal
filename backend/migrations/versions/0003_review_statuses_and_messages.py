"""Review statuses and messages

Revision ID: 0003
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"


def _statuses(allowed: str) -> None:
    op.drop_constraint("version_status", "dataset_versions", type_="check")
    op.create_check_constraint("version_status", "dataset_versions", f"status IN ({allowed})")


def upgrade() -> None:
    _statuses("'draft', 'submitted', 'returned', 'published', 'withdrawn'")
    op.create_table(
        "review_messages",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("dataset_id", sa.Uuid(), nullable=False),
        sa.Column("author_id", sa.Uuid(), nullable=False),
        sa.Column(
            "at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column("body", sa.String(), nullable=False),
        sa.ForeignKeyConstraint(
            ["author_id"],
            ["users.id"],
        ),
        sa.ForeignKeyConstraint(["dataset_id"], ["datasets.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_review_messages_dataset_id"), "review_messages", ["dataset_id"], unique=False
    )
    op.alter_column("dataset_versions", "status", type_=sa.String(9))


def downgrade() -> None:
    _statuses("'draft'")
    op.alter_column("dataset_versions", "status", type_=sa.String(5))
    op.drop_index(op.f("ix_review_messages_dataset_id"), table_name="review_messages")
    op.drop_table("review_messages")
