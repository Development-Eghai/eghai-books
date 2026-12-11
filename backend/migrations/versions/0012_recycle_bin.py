"""recycle_bin: deleted records kept for 30 days so they can be restored. Tenant RLS, plus a platform policy so the
nightly job can remove entries past their expiry.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-11 14:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0012"
down_revision: Union[str, None] = "0011"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "recycle_bin",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("tenant_id", sa.UUID(), nullable=False),
        sa.Column("company_id", sa.UUID(), nullable=True),
        sa.Column("entity_type", sa.String(30), nullable=False),
        sa.Column("entity_id", sa.UUID(), nullable=False),
        sa.Column("label", sa.String(300), nullable=False),
        sa.Column("detail", sa.String(300), nullable=True),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("deleted_by", sa.UUID(), nullable=True),
        sa.Column("deleted_by_label", sa.String(320), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"], ondelete="CASCADE",
                                name=op.f("fk_recycle_bin_tenant_id_company_id_companies")),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_recycle_bin_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_recycle_bin")),
    )
    op.create_index(op.f("ix_recycle_bin_tenant_id"), "recycle_bin", ["tenant_id"], unique=False)
    op.create_index("ix_recycle_bin_company_deleted", "recycle_bin", ["company_id", "deleted_at"], unique=False)
    op.create_index("ix_recycle_bin_expires", "recycle_bin", ["expires_at"], unique=False)
    op.execute("ALTER TABLE recycle_bin ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE recycle_bin FORCE ROW LEVEL SECURITY")
    op.execute("CREATE POLICY p_tenant ON recycle_bin FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())")
    op.execute("CREATE POLICY p_platform ON recycle_bin FOR ALL USING (app_is_platform())")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS p_platform ON recycle_bin")
    op.execute("DROP POLICY IF EXISTS p_tenant ON recycle_bin")
    op.drop_table("recycle_bin")
