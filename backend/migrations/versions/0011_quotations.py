"""quotations + quotation_lines (estimates to customers; no ledger or stock effect) and invoices.quotation_id, which links
a sales invoice made with "Convert to invoice" back to its quotation. Tenant RLS on both new tables.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-11 10:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0011"
down_revision: Union[str, None] = "0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

MONEY = sa.Numeric(18, 2)


def _rls(table: str) -> None:
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY p_tenant ON {table} FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())")


def upgrade() -> None:
    op.create_table(
        "quotations",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("tenant_id", sa.UUID(), nullable=False),
        sa.Column("company_id", sa.UUID(), nullable=False),
        sa.Column("number", sa.String(40), nullable=False),
        sa.Column("status", sa.String(10), server_default="open", nullable=False),
        sa.Column("quote_date", sa.Date(), nullable=False),
        sa.Column("valid_until", sa.Date(), nullable=True),
        sa.Column("reference_no", sa.String(60), nullable=True),
        sa.Column("party_id", sa.UUID(), nullable=False),
        sa.Column("party_snapshot", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("seller_snapshot", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("gst_registration_id", sa.UUID(), nullable=True),
        sa.Column("document_type", sa.String(16), server_default="tax_invoice", nullable=False),
        sa.Column("seller_gstin", sa.String(15), nullable=True),
        sa.Column("seller_state_code", sa.String(2), nullable=True),
        sa.Column("place_of_supply", sa.String(2), nullable=True),
        sa.Column("tax_regime", sa.String(6), server_default="none", nullable=False),
        *[sa.Column(c, MONEY, server_default="0", nullable=False) for c in (
            "taxable_total", "discount_total", "cgst_total", "sgst_total", "utgst_total", "igst_total", "round_off", "grand_total")],
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("terms", sa.Text(), nullable=True),
        sa.Column("created_by", sa.UUID(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("status_changed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('open', 'accepted', 'declined')", name=op.f("ck_quotations_status")),
        sa.CheckConstraint("document_type IN ('tax_invoice', 'bill_of_supply')", name=op.f("ck_quotations_document_type")),
        sa.CheckConstraint("tax_regime IN ('intra', 'inter', 'none')", name=op.f("ck_quotations_tax_regime")),
        sa.CheckConstraint("grand_total >= 0", name=op.f("ck_quotations_total_nonneg")),
        sa.CheckConstraint("valid_until IS NULL OR valid_until >= quote_date", name=op.f("ck_quotations_valid_after_date")),
        sa.ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"],
                                name=op.f("fk_quotations_tenant_id_company_id_companies")),
        sa.ForeignKeyConstraint(["tenant_id", "party_id"], ["parties.tenant_id", "parties.id"], name=op.f("fk_quotations_tenant_id_party_id_parties")),
        sa.ForeignKeyConstraint(["tenant_id", "gst_registration_id"], ["gst_registrations.tenant_id", "gst_registrations.id"],
                                name=op.f("fk_quotations_tenant_id_gst_registration_id_gst_registrations")),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_quotations_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_quotations")),
        sa.UniqueConstraint("tenant_id", "id", name=op.f("uq_quotations_tenant_id_id")),
        sa.UniqueConstraint("company_id", "number", name=op.f("uq_quotations_company_id_number")),
    )
    op.create_index(op.f("ix_quotations_tenant_id"), "quotations", ["tenant_id"], unique=False)
    op.create_index("ix_quotations_company_date", "quotations", ["company_id", "quote_date"], unique=False)
    op.create_index("ix_quotations_party", "quotations", ["party_id"], unique=False)
    _rls("quotations")

    op.create_table(
        "quotation_lines",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("tenant_id", sa.UUID(), nullable=False),
        sa.Column("quotation_id", sa.UUID(), nullable=False),
        sa.Column("line_no", sa.Integer(), nullable=False),
        sa.Column("item_id", sa.UUID(), nullable=True),
        sa.Column("description", sa.String(500), nullable=False),
        sa.Column("hsn_sac", sa.String(8), nullable=True),
        sa.Column("quantity", sa.Numeric(18, 4), nullable=False),
        sa.Column("unit", sa.String(12), server_default="Nos", nullable=False),
        sa.Column("rate", sa.Numeric(18, 4), nullable=False),
        sa.Column("price_includes_tax", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("discount_percent", sa.Numeric(9, 4), server_default="0", nullable=False),
        sa.Column("discount_amount", MONEY, server_default="0", nullable=False),
        sa.Column("gst_rate", sa.Numeric(9, 4), server_default="0", nullable=False),
        sa.Column("taxable_value", MONEY, nullable=False),
        *[sa.Column(c, MONEY, server_default="0", nullable=False) for c in ("cgst_amount", "sgst_amount", "utgst_amount", "igst_amount")],
        sa.Column("line_total", MONEY, nullable=False),
        sa.CheckConstraint("quantity > 0", name=op.f("ck_quotation_lines_qty_positive")),
        sa.CheckConstraint("taxable_value >= 0", name=op.f("ck_quotation_lines_taxable_nonneg")),
        sa.ForeignKeyConstraint(["tenant_id", "quotation_id"], ["quotations.tenant_id", "quotations.id"], ondelete="CASCADE",
                                name=op.f("fk_quotation_lines_tenant_id_quotation_id_quotations")),
        sa.ForeignKeyConstraint(["tenant_id", "item_id"], ["items.tenant_id", "items.id"], name=op.f("fk_quotation_lines_tenant_id_item_id_items")),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_quotation_lines_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_quotation_lines")),
        sa.UniqueConstraint("quotation_id", "line_no", name=op.f("uq_quotation_lines_quotation_id_line_no")),
    )
    op.create_index(op.f("ix_quotation_lines_tenant_id"), "quotation_lines", ["tenant_id"], unique=False)
    op.create_index(op.f("ix_quotation_lines_quotation_id"), "quotation_lines", ["quotation_id"], unique=False)
    _rls("quotation_lines")

    op.add_column("invoices", sa.Column("quotation_id", sa.UUID(), nullable=True))
    op.create_foreign_key(op.f("fk_invoices_tenant_id_quotation_id_quotations"), "invoices", "quotations",
                          ["tenant_id", "quotation_id"], ["tenant_id", "id"])
    op.create_index("ix_invoices_quotation", "invoices", ["quotation_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_invoices_quotation", table_name="invoices")
    op.drop_constraint(op.f("fk_invoices_tenant_id_quotation_id_quotations"), "invoices", type_="foreignkey")
    op.drop_column("invoices", "quotation_id")
    for t in ("quotation_lines", "quotations"):
        op.execute(f"DROP POLICY IF EXISTS p_tenant ON {t}")
        op.drop_table(t)
