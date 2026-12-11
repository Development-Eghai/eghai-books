"""The books: parties, items, vouchers + the double-entry journal, trade documents and payment allocations (Phases 3-4).

Immutability and balance are enforced IN THE DATABASE (migration 0004), not only in services:
* `journal_lines` are append-only; a voucher's lines must sum to Dr = Cr at commit.
* A posted voucher / invoice can only move to 'cancelled'; its figures can never change; cancelled ones are frozen.
* `payment_allocations` are append-only and can never exceed an invoice's total.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Identity, Index, Integer,
    Numeric, String, Text, UniqueConstraint, text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, in_list, ts_created, ts_updated, uuid_pk


def _tenant() -> Mapped[uuid.UUID]:
    return mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)


def _company_fk() -> ForeignKeyConstraint:
    return ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"])


class Party(Base):
    """A customer or a supplier. Each party owns exactly one ledger (Sundry Debtors / Sundry Creditors)."""

    __tablename__ = "parties"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("tenant_id", "id"),
        UniqueConstraint("company_id", "ledger_id"),
        ForeignKeyConstraint(["tenant_id", "ledger_id"], ["ledgers.tenant_id", "ledgers.id"]),
        Index("ix_parties_company_kind_name", "company_id", "kind", text("lower(name)")),
        CheckConstraint(in_list("kind", ("customer", "supplier")), name="kind"),
        CheckConstraint(in_list("gst_treatment", ("registered", "unregistered", "composition", "consumer")), name="gst_treatment"),
        CheckConstraint("gstin IS NULL OR char_length(gstin) = 15", name="gstin_len"),
        CheckConstraint("gst_treatment <> 'registered' OR gstin IS NOT NULL", name="registered_has_gstin"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    ledger_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    gst_treatment: Mapped[str] = mapped_column(String(14), nullable=False, server_default="unregistered")
    gstin: Mapped[str | None] = mapped_column(String(15))
    pan: Mapped[str | None] = mapped_column(String(10))
    state_code: Mapped[str | None] = mapped_column(String(2))
    address_line1: Mapped[str | None] = mapped_column(String(200))
    address_line2: Mapped[str | None] = mapped_column(String(200))
    city: Mapped[str | None] = mapped_column(String(100))
    pin_code: Mapped[str | None] = mapped_column(String(10))
    contact_person: Mapped[str | None] = mapped_column(String(120))
    email: Mapped[str | None] = mapped_column(String(320))
    phone: Mapped[str | None] = mapped_column(String(32))
    credit_period_days: Mapped[int | None] = mapped_column(Integer)
    credit_limit: Mapped[Decimal | None] = mapped_column(Numeric(18, 2))
    notes: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class Item(Base):
    """A product or service that can be put on an invoice. Products carry stock (see StockMovement); services never do."""

    __tablename__ = "items"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("tenant_id", "id"),
        ForeignKeyConstraint(["company_id", "stock_group_id"], ["stock_groups.company_id", "stock_groups.id"]),
        CheckConstraint("kind = 'product' OR stock_group_id IS NULL", name="group_only_for_products"),
        Index("uq_items_company_name_lower", "company_id", text("lower(name)"), unique=True),
        Index("uq_items_company_sku_lower", "company_id", text("lower(sku)"), unique=True, postgresql_where=text("sku IS NOT NULL")),
        Index("uq_items_company_barcode", "company_id", "barcode", unique=True, postgresql_where=text("barcode IS NOT NULL")),
        CheckConstraint(in_list("kind", ("product", "service")), name="kind"),
        CheckConstraint("gst_rate >= 0 AND gst_rate <= 100", name="gst_rate_range"),
        CheckConstraint("sale_price >= 0 AND purchase_price >= 0", name="prices_nonneg"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    sku: Mapped[str | None] = mapped_column(String(60))
    barcode: Mapped[str | None] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(10), nullable=False, server_default="product")
    hsn_sac: Mapped[str | None] = mapped_column(String(8))
    unit: Mapped[str] = mapped_column(String(12), nullable=False, server_default="Nos")
    gst_rate: Mapped[Decimal] = mapped_column(Numeric(9, 4), nullable=False, server_default="0")
    sale_price: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, server_default="0")
    purchase_price: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, server_default="0")
    price_includes_tax: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    description: Mapped[str | None] = mapped_column(Text)
    reorder_level: Mapped[Decimal | None] = mapped_column(Numeric(18, 4))
    stock_group_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class Voucher(Base):
    """A posted accounting document. Vouchers are created already posted; the only later change is cancellation
    (which adds reversing journal lines - nothing is edited or deleted)."""

    __tablename__ = "vouchers"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("tenant_id", "id"),
        ForeignKeyConstraint(["tenant_id", "financial_year_id"], ["financial_years.tenant_id", "financial_years.id"]),
        ForeignKeyConstraint(["tenant_id", "voucher_type_id"], ["voucher_types.tenant_id", "voucher_types.id"]),
        ForeignKeyConstraint(["tenant_id", "party_id"], ["parties.tenant_id", "parties.id"]),
        UniqueConstraint("company_id", "voucher_type_id", "series_key", "number", name="uq_vouchers_series_number"),
        Index("ix_vouchers_company_date", "company_id", "voucher_date"),
        Index("ix_vouchers_party", "party_id"),
        CheckConstraint(in_list("status", ("posted", "cancelled")), name="status"),
        CheckConstraint("total_amount > 0", name="total_positive"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    voucher_type_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    voucher_code: Mapped[str] = mapped_column(String(32), nullable=False)
    financial_year_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    series_key: Mapped[str] = mapped_column(String(40), nullable=False)
    number: Mapped[str] = mapped_column(String(40), nullable=False)
    voucher_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="posted")
    party_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    narration: Mapped[str | None] = mapped_column(Text)
    reference: Mapped[str | None] = mapped_column(String(60))
    total_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)  # sum of debits
    source: Mapped[str] = mapped_column(String(24), nullable=False, server_default="manual")
    posted_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    posted_at: Mapped[datetime] = ts_created()
    cancelled_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(300))


class JournalLine(Base):
    """One debit or credit against a ledger. Append-only. A reversal of a cancelled voucher is a set of mirror lines
    with is_reversal = true, dated on the original voucher date so the document nets to zero in its own period."""

    __tablename__ = "journal_lines"
    __table_args__ = (
        _company_fk(),
        ForeignKeyConstraint(["tenant_id", "voucher_id"], ["vouchers.tenant_id", "vouchers.id"]),
        ForeignKeyConstraint(["tenant_id", "ledger_id"], ["ledgers.tenant_id", "ledgers.id"]),
        ForeignKeyConstraint(["tenant_id", "party_id"], ["parties.tenant_id", "parties.id"]),
        Index("ix_journal_lines_ledger_date", "company_id", "ledger_id", "entry_date"),
        Index("ix_journal_lines_voucher", "voucher_id"),
        CheckConstraint("debit >= 0 AND credit >= 0", name="nonneg"),
        CheckConstraint("debit = 0 OR credit = 0", name="one_side"),
        CheckConstraint("debit + credit > 0", name="nonzero"),
    )
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    voucher_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    line_no: Mapped[int] = mapped_column(Integer, nullable=False)
    ledger_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    party_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    entry_date: Mapped[date] = mapped_column(Date, nullable=False)
    debit: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    credit: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    narration: Mapped[str | None] = mapped_column(String(500))
    is_reversal: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = ts_created()


class VoucherCounter(Base):
    """Gap-free numbering: the row is locked (SELECT ... FOR UPDATE) while a number is taken, and the increment
    commits or rolls back together with the voucher itself."""

    __tablename__ = "voucher_counters"
    __table_args__ = (
        _company_fk(),
        ForeignKeyConstraint(["tenant_id", "voucher_type_id"], ["voucher_types.tenant_id", "voucher_types.id"]),
        CheckConstraint("next_number >= 1", name="next_positive"),
    )
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    voucher_type_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    series_key: Mapped[str] = mapped_column(String(40), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = _tenant()
    next_number: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")


class Invoice(Base):
    """A sales invoice (direction='sale') or purchase bill (direction='purchase'). Drafts are freely editable and carry no
    number; posting assigns the number, writes the voucher and freezes the document."""

    __tablename__ = "invoices"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("tenant_id", "id"),
        ForeignKeyConstraint(["tenant_id", "party_id"], ["parties.tenant_id", "parties.id"]),
        ForeignKeyConstraint(["tenant_id", "voucher_id"], ["vouchers.tenant_id", "vouchers.id"]),
        ForeignKeyConstraint(["tenant_id", "gst_registration_id"], ["gst_registrations.tenant_id", "gst_registrations.id"]),
        ForeignKeyConstraint(["tenant_id", "original_invoice_id"], ["invoices.tenant_id", "invoices.id"]),
        ForeignKeyConstraint(["tenant_id", "quotation_id"], ["quotations.tenant_id", "quotations.id"]),
        Index("ix_invoices_quotation", "quotation_id"),
        Index("ix_invoices_company_dir_date", "company_id", "direction", "invoice_date"),
        Index("ix_invoices_party", "party_id"),
        Index("ix_invoices_original", "original_invoice_id"),
        Index("uq_invoices_supplier_ref", "company_id", "party_id", text("lower(reference_no)"), unique=True,
              postgresql_where=text("direction = 'purchase' AND status <> 'cancelled' AND reference_no IS NOT NULL AND note_kind IS NULL")),
        CheckConstraint("note_kind IS NULL OR note_kind IN ('credit_note', 'debit_note')", name="note_kind"),
        CheckConstraint("(note_kind IS NULL AND original_invoice_id IS NULL AND note_reason IS NULL) OR (note_kind IS NOT NULL AND original_invoice_id IS NOT NULL)",
                        name="note_has_original"),
        CheckConstraint("note_kind IS NULL OR (note_kind = 'credit_note' AND direction = 'sale') OR (note_kind = 'debit_note' AND direction = 'purchase')",
                        name="note_direction"),
        CheckConstraint(in_list("direction", ("sale", "purchase")), name="direction"),
        CheckConstraint(in_list("status", ("draft", "posted", "cancelled")), name="status"),
        CheckConstraint(in_list("document_type", ("tax_invoice", "bill_of_supply")), name="document_type"),
        CheckConstraint(in_list("tax_regime", ("intra", "inter", "none")), name="tax_regime"),
        CheckConstraint("status = 'draft' OR (number IS NOT NULL AND voucher_id IS NOT NULL)", name="posted_has_number"),
        CheckConstraint("grand_total >= 0", name="total_nonneg"),
        CheckConstraint("due_date IS NULL OR due_date >= invoice_date", name="due_after_date"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    direction: Mapped[str] = mapped_column(String(10), nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="draft")
    document_type: Mapped[str] = mapped_column(String(16), nullable=False, server_default="tax_invoice")
    # A credit note (against a sale) or debit note (against a purchase) is an invoice row with note_kind set.
    note_kind: Mapped[str | None] = mapped_column(String(12))
    original_invoice_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    note_reason: Mapped[str | None] = mapped_column(String(30))
    number: Mapped[str | None] = mapped_column(String(40))
    reference_no: Mapped[str | None] = mapped_column(String(60))   # supplier's bill no (purchase) / buyer's PO ref (sale)
    voucher_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    invoice_date: Mapped[date] = mapped_column(Date, nullable=False)
    due_date: Mapped[date | None] = mapped_column(Date)
    party_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    party_snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    seller_snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))  # the business, as issued
    gst_registration_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    seller_gstin: Mapped[str | None] = mapped_column(String(15))
    seller_state_code: Mapped[str | None] = mapped_column(String(2))
    place_of_supply: Mapped[str | None] = mapped_column(String(2))
    tax_regime: Mapped[str] = mapped_column(String(6), nullable=False, server_default="none")
    taxable_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    discount_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    cgst_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    sgst_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    utgst_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    igst_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    round_off: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    grand_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    notes: Mapped[str | None] = mapped_column(Text)
    terms: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(300))
    # a sales invoice made from a quotation ("Convert to invoice"); the quotation counts as converted while this invoice is live
    quotation_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))


class InvoiceLine(Base):
    __tablename__ = "invoice_lines"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "invoice_id"], ["invoices.tenant_id", "invoices.id"], ondelete="CASCADE"),
        ForeignKeyConstraint(["tenant_id", "item_id"], ["items.tenant_id", "items.id"]),
        UniqueConstraint("invoice_id", "line_no"),
        CheckConstraint("quantity > 0", name="qty_positive"),
        CheckConstraint("taxable_value >= 0", name="taxable_nonneg"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = _tenant()
    invoice_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, index=True)
    line_no: Mapped[int] = mapped_column(Integer, nullable=False)
    item_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    description: Mapped[str] = mapped_column(String(500), nullable=False)
    hsn_sac: Mapped[str | None] = mapped_column(String(8))
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    unit: Mapped[str] = mapped_column(String(12), nullable=False, server_default="Nos")
    rate: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    price_includes_tax: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    discount_percent: Mapped[Decimal] = mapped_column(Numeric(9, 4), nullable=False, server_default="0")
    discount_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    gst_rate: Mapped[Decimal] = mapped_column(Numeric(9, 4), nullable=False, server_default="0")
    taxable_value: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    cgst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    sgst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    utgst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    igst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    line_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)


class PaymentAllocation(Base):
    """Part of a receipt / supplier payment applied to an invoice. Append-only. An allocation counts only while its
    voucher is 'posted', so cancelling the voucher releases the invoice again without editing any row."""

    __tablename__ = "payment_allocations"
    __table_args__ = (
        _company_fk(),
        ForeignKeyConstraint(["tenant_id", "voucher_id"], ["vouchers.tenant_id", "vouchers.id"]),
        ForeignKeyConstraint(["tenant_id", "invoice_id"], ["invoices.tenant_id", "invoices.id"]),
        UniqueConstraint("voucher_id", "invoice_id"),
        Index("ix_payment_allocations_invoice", "invoice_id"),
        CheckConstraint("amount > 0", name="amount_positive"),
    )
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    voucher_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    invoice_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    created_at: Mapped[datetime] = ts_created()


class BankClearing(Base):
    """A journal line of a bank ledger that has appeared on the bank statement (manual reconciliation). Deleting the row
    'un-clears' the line; the journal itself is never touched."""

    __tablename__ = "bank_clearings"
    __table_args__ = (
        _company_fk(),
        ForeignKeyConstraint(["tenant_id", "ledger_id"], ["ledgers.tenant_id", "ledgers.id"]),
        UniqueConstraint("journal_line_id"),
        Index("ix_bank_clearings_ledger", "company_id", "ledger_id"),
    )
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    ledger_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    journal_line_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("journal_lines.id"), nullable=False)
    cleared_on: Mapped[date] = mapped_column(Date, nullable=False)
    cleared_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_at: Mapped[datetime] = ts_created()


class StockAdjustment(Base):
    """Opening stock or a manual stock correction (damage, loss, count difference). Never edited; only cancelled
    (cancelling adds reversing movements)."""

    __tablename__ = "stock_adjustments"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("tenant_id", "id"),
        UniqueConstraint("company_id", "number"),
        CheckConstraint(in_list("kind", ("opening", "adjustment")), name="kind"),
        CheckConstraint(in_list("status", ("posted", "cancelled")), name="status"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    number: Mapped[str] = mapped_column(String(40), nullable=False)
    adjustment_date: Mapped[date] = mapped_column(Date, nullable=False)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    reason: Mapped[str] = mapped_column(String(300), nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="posted")
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_at: Mapped[datetime] = ts_created()
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(300))


class StockMovement(Base):
    """One change in the quantity of a product. Written only by posting / cancelling an invoice, bill, note or stock
    adjustment, in the same transaction. Append-only: a cancellation adds an opposite movement. Values are derived
    (weighted average) when reported, never stored, so a back-dated entry cannot leave a stale valuation behind."""

    __tablename__ = "stock_movements"
    __table_args__ = (
        _company_fk(),
        ForeignKeyConstraint(["tenant_id", "item_id"], ["items.tenant_id", "items.id"]),
        ForeignKeyConstraint(["tenant_id", "invoice_id"], ["invoices.tenant_id", "invoices.id"]),
        ForeignKeyConstraint(["tenant_id", "adjustment_id"], ["stock_adjustments.tenant_id", "stock_adjustments.id"]),
        CheckConstraint("(qty_in > 0 AND qty_out = 0) OR (qty_out > 0 AND qty_in = 0)", name="one_direction"),
        CheckConstraint("(invoice_id IS NULL) <> (adjustment_id IS NULL)", name="one_source"),
        CheckConstraint("unit_cost IS NULL OR unit_cost >= 0", name="cost_nonneg"),
        Index("ix_stock_movements_item_date", "company_id", "item_id", "movement_date", "id"),
    )
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    item_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    movement_date: Mapped[date] = mapped_column(Date, nullable=False)
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    invoice_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), index=True)
    adjustment_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), index=True)
    qty_in: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, server_default="0")
    qty_out: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, server_default="0")
    # cost per unit for purchases / opening stock / priced increases; NULL = valued at the running average
    unit_cost: Mapped[Decimal | None] = mapped_column(Numeric(18, 4))
    is_reversal: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = ts_created()


class Quotation(Base):
    """A quotation / estimate to a customer. Numbered when saved; it never touches the ledgers or stock. "Convert to
    invoice" makes a draft sales invoice from it (invoices.quotation_id); while that invoice is live it counts as converted."""

    __tablename__ = "quotations"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("tenant_id", "id"),
        UniqueConstraint("company_id", "number"),
        ForeignKeyConstraint(["tenant_id", "party_id"], ["parties.tenant_id", "parties.id"]),
        ForeignKeyConstraint(["tenant_id", "gst_registration_id"], ["gst_registrations.tenant_id", "gst_registrations.id"]),
        Index("ix_quotations_company_date", "company_id", "quote_date"),
        Index("ix_quotations_party", "party_id"),
        CheckConstraint(in_list("status", ("open", "accepted", "declined")), name="status"),
        CheckConstraint(in_list("document_type", ("tax_invoice", "bill_of_supply")), name="document_type"),
        CheckConstraint(in_list("tax_regime", ("intra", "inter", "none")), name="tax_regime"),
        CheckConstraint("grand_total >= 0", name="total_nonneg"),
        CheckConstraint("valid_until IS NULL OR valid_until >= quote_date", name="valid_after_date"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    number: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="open")
    quote_date: Mapped[date] = mapped_column(Date, nullable=False)
    valid_until: Mapped[date | None] = mapped_column(Date)
    reference_no: Mapped[str | None] = mapped_column(String(60))
    party_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    party_snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    seller_snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    gst_registration_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    document_type: Mapped[str] = mapped_column(String(16), nullable=False, server_default="tax_invoice")
    seller_gstin: Mapped[str | None] = mapped_column(String(15))
    seller_state_code: Mapped[str | None] = mapped_column(String(2))
    place_of_supply: Mapped[str | None] = mapped_column(String(2))
    tax_regime: Mapped[str] = mapped_column(String(6), nullable=False, server_default="none")
    taxable_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    discount_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    cgst_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    sgst_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    utgst_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    igst_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    round_off: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    grand_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    notes: Mapped[str | None] = mapped_column(Text)
    terms: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()
    status_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class QuotationLine(Base):
    __tablename__ = "quotation_lines"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "quotation_id"], ["quotations.tenant_id", "quotations.id"], ondelete="CASCADE"),
        ForeignKeyConstraint(["tenant_id", "item_id"], ["items.tenant_id", "items.id"]),
        UniqueConstraint("quotation_id", "line_no"),
        CheckConstraint("quantity > 0", name="qty_positive"),
        CheckConstraint("taxable_value >= 0", name="taxable_nonneg"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = _tenant()
    quotation_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, index=True)
    line_no: Mapped[int] = mapped_column(Integer, nullable=False)
    item_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    description: Mapped[str] = mapped_column(String(500), nullable=False)
    hsn_sac: Mapped[str | None] = mapped_column(String(8))
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    unit: Mapped[str] = mapped_column(String(12), nullable=False, server_default="Nos")
    rate: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    price_includes_tax: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    discount_percent: Mapped[Decimal] = mapped_column(Numeric(9, 4), nullable=False, server_default="0")
    discount_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    gst_rate: Mapped[Decimal] = mapped_column(Numeric(9, 4), nullable=False, server_default="0")
    taxable_value: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    cgst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    sgst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    utgst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    igst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    line_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)


class RecycleBinEntry(Base):
    """A deleted record, kept for RECYCLE_DAYS so it can be restored. The rows themselves are removed from their tables (so
    no list, report, search or export can ever include them); `payload` holds them exactly as they were, parents first, and
    restoring re-inserts them with the same ids. Tenant-wide records (custom roles) have no company."""

    __tablename__ = "recycle_bin"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"], ondelete="CASCADE"),
        Index("ix_recycle_bin_company_deleted", "company_id", "deleted_at"),
        Index("ix_recycle_bin_expires", "expires_at"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = _tenant()
    company_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    entity_type: Mapped[str] = mapped_column(String(30), nullable=False)
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    label: Mapped[str] = mapped_column(String(300), nullable=False)
    detail: Mapped[str | None] = mapped_column(String(300))
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    deleted_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    deleted_by_label: Mapped[str | None] = mapped_column(String(320))
    deleted_at: Mapped[datetime] = ts_created()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
