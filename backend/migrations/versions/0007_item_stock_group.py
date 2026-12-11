"""items.stock_group_id: file products under a stock group (the stock_groups table and its 'Primary' root exist since 0001)

* FK (company_id, stock_group_id) -> stock_groups(company_id, id): a product can only sit in a group of its own company,
  and a group that still holds products cannot be deleted.
* Services never carry a stock group (check constraint). NULL = directly under Primary.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-10 21:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0007"
down_revision: Union[str, None] = "0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("items", sa.Column("stock_group_id", sa.UUID(), nullable=True))
    op.create_index(op.f("ix_items_stock_group_id"), "items", ["stock_group_id"], unique=False)
    op.create_foreign_key(op.f("fk_items_company_id_stock_group_id_stock_groups"), "items", "stock_groups",
                          ["company_id", "stock_group_id"], ["company_id", "id"])
    op.create_check_constraint(op.f("ck_items_group_only_for_products"), "items", "kind = 'product' OR stock_group_id IS NULL")
    op.create_check_constraint(op.f("ck_stock_groups_not_own_parent"), "stock_groups", "parent_id IS NULL OR parent_id <> id")
    op.create_index(op.f("ix_stock_groups_parent_id"), "stock_groups", ["parent_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_stock_groups_parent_id"), table_name="stock_groups")
    op.drop_constraint(op.f("ck_stock_groups_not_own_parent"), "stock_groups", type_="check")
    op.drop_constraint(op.f("ck_items_group_only_for_products"), "items", type_="check")
    op.drop_constraint(op.f("fk_items_company_id_stock_group_id_stock_groups"), "items", type_="foreignkey")
    op.drop_index(op.f("ix_items_stock_group_id"), table_name="items")
    op.drop_column("items", "stock_group_id")
