"""items.barcode: optional barcode per item, unique within a company (exact match, as a scanner types it)

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-10 23:30:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0009"
down_revision: Union[str, None] = "0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("items", sa.Column("barcode", sa.String(64), nullable=True))
    op.create_index("uq_items_company_barcode", "items", ["company_id", "barcode"], unique=True,
                    postgresql_where=sa.text("barcode IS NOT NULL"))


def downgrade() -> None:
    op.drop_index("uq_items_company_barcode", table_name="items")
    op.drop_column("items", "barcode")
