"""company_logos: the business's own logo (PNG / JPEG / WebP, max 300 KB), tenant-only RLS

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-10 22:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0008"
down_revision: Union[str, None] = "0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "company_logos",
        sa.Column("company_id", sa.UUID(), nullable=False),
        sa.Column("tenant_id", sa.UUID(), nullable=False),
        sa.Column("mime", sa.String(length=12), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("mime IN ('image/png', 'image/jpeg', 'image/webp')", name=op.f("ck_company_logos_mime")),
        sa.CheckConstraint("octet_length(data) BETWEEN 1 AND 307200", name=op.f("ck_company_logos_size")),
        sa.ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"], ondelete="CASCADE",
                                name=op.f("fk_company_logos_tenant_id_company_id_companies")),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_company_logos_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("company_id", name=op.f("pk_company_logos")),
    )
    op.create_index(op.f("ix_company_logos_tenant_id"), "company_logos", ["tenant_id"], unique=False)
    op.execute("ALTER TABLE company_logos ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE company_logos FORCE ROW LEVEL SECURITY")
    op.execute("CREATE POLICY p_tenant ON company_logos FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS p_tenant ON company_logos")
    op.drop_index(op.f("ix_company_logos_tenant_id"), table_name="company_logos")
    op.drop_table("company_logos")
