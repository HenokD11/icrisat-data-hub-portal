"""Indexes on dataset files: SHA-256 (every upload and file detail) and the tables' fingerprints
(duplicates.copies). Additive only.

Revision ID: 0008
Revises: 0007
"""

from alembic import op

revision = "0008"
down_revision = "0007"


def upgrade() -> None:
    op.create_index("ix_dataset_files_sha256", "dataset_files", ["sha256"])
    op.create_index(
        "ix_dataset_files_tables",
        "dataset_files",
        ["tables"],
        postgresql_using="gin",
        postgresql_ops={"tables": "jsonb_path_ops"},
    )


def downgrade() -> None:
    op.drop_index("ix_dataset_files_tables", "dataset_files")
    op.drop_index("ix_dataset_files_sha256", "dataset_files")
