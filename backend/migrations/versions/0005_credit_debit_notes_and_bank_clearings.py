"""credit / debit notes and bank clearings

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-10

* A credit note (against a sale) / debit note (against a purchase) is an `invoices` row with `note_kind` set and a mandatory
  `original_invoice_id`. It posts the mirror-image entries of the document it corrects and is applied to that document
  through `payment_allocations`, so every outstanding / ageing figure already accounts for it.
* The integrity triggers of migration 0004 are replaced (CREATE OR REPLACE) so that notes are covered: the new columns are
  frozen once posted, a document with posted notes cannot be cancelled, and an allocation of a note may only target its own
  original document.
* `bank_clearings`: manual bank reconciliation marks (which journal lines appeared on the statement). Tenant-only RLS.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0005'
down_revision: Union[str, None] = '0004'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('bank_clearings',
    sa.Column('id', sa.BigInteger(), sa.Identity(always=False), nullable=False),
    sa.Column('tenant_id', sa.UUID(), nullable=False),
    sa.Column('company_id', sa.UUID(), nullable=False),
    sa.Column('ledger_id', sa.UUID(), nullable=False),
    sa.Column('journal_line_id', sa.BigInteger(), nullable=False),
    sa.Column('cleared_on', sa.Date(), nullable=False),
    sa.Column('cleared_by', sa.UUID(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['journal_line_id'], ['journal_lines.id'], name=op.f('fk_bank_clearings_journal_line_id_journal_lines')),
    sa.ForeignKeyConstraint(['tenant_id', 'company_id'], ['companies.tenant_id', 'companies.id'], name=op.f('fk_bank_clearings_tenant_id_company_id_companies')),
    sa.ForeignKeyConstraint(['tenant_id', 'ledger_id'], ['ledgers.tenant_id', 'ledgers.id'], name=op.f('fk_bank_clearings_tenant_id_ledger_id_ledgers')),
    sa.ForeignKeyConstraint(['tenant_id'], ['tenants.id'], name=op.f('fk_bank_clearings_tenant_id_tenants')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_bank_clearings')),
    sa.UniqueConstraint('journal_line_id', name=op.f('uq_bank_clearings_journal_line_id'))
    )
    op.create_index('ix_bank_clearings_ledger', 'bank_clearings', ['company_id', 'ledger_id'], unique=False)
    op.create_index(op.f('ix_bank_clearings_tenant_id'), 'bank_clearings', ['tenant_id'], unique=False)
    op.execute("ALTER TABLE bank_clearings ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE bank_clearings FORCE ROW LEVEL SECURITY")
    op.execute("CREATE POLICY p_tenant ON bank_clearings FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())")

    op.add_column('invoices', sa.Column('note_kind', sa.String(length=12), nullable=True))
    op.add_column('invoices', sa.Column('original_invoice_id', sa.UUID(), nullable=True))
    op.add_column('invoices', sa.Column('note_reason', sa.String(length=30), nullable=True))
    op.create_index('ix_invoices_original', 'invoices', ['original_invoice_id'], unique=False)
    op.create_foreign_key(op.f('fk_invoices_tenant_id_original_invoice_id_invoices'), 'invoices', 'invoices', ['tenant_id', 'original_invoice_id'], ['tenant_id', 'id'])
    op.create_check_constraint(op.f('ck_invoices_note_kind'), 'invoices', "note_kind IS NULL OR note_kind IN ('credit_note', 'debit_note')")
    op.create_check_constraint(op.f('ck_invoices_note_has_original'), 'invoices',
        "(note_kind IS NULL AND original_invoice_id IS NULL AND note_reason IS NULL) OR (note_kind IS NOT NULL AND original_invoice_id IS NOT NULL)")
    op.create_check_constraint(op.f('ck_invoices_note_direction'), 'invoices',
        "note_kind IS NULL OR (note_kind = 'credit_note' AND direction = 'sale') OR (note_kind = 'debit_note' AND direction = 'purchase')")
    # a supplier bill number is unique per supplier among bills (notes are exempt)
    op.drop_index('uq_invoices_supplier_ref', table_name='invoices')
    op.create_index('uq_invoices_supplier_ref', 'invoices', ['company_id', 'party_id', sa.literal_column('lower(reference_no)')], unique=True,
                    postgresql_where=sa.text("direction = 'purchase' AND status <> 'cancelled' AND reference_no IS NOT NULL AND note_kind IS NULL"))

    # ---- trigger functions, replaced to cover notes
    op.execute("""
        CREATE OR REPLACE FUNCTION invoices_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP = 'DELETE' THEN
            IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'only draft documents can be deleted; cancel a posted one' USING ERRCODE = '55000'; END IF;
            RETURN OLD;
          END IF;
          IF OLD.status = 'cancelled' THEN RAISE EXCEPTION 'a cancelled document is frozen' USING ERRCODE = '55000'; END IF;
          IF OLD.status = 'draft' THEN
            IF NEW.status = 'cancelled' THEN RAISE EXCEPTION 'a draft is deleted, not cancelled' USING ERRCODE = '55000'; END IF;
            RETURN NEW;
          END IF;
          -- posted: only the move to cancelled, with every business column unchanged
          IF NEW.status <> 'cancelled' OR ROW(NEW.tenant_id, NEW.company_id, NEW.direction, NEW.document_type, NEW.note_kind,
               NEW.original_invoice_id, NEW.note_reason, NEW.number,
               NEW.reference_no, NEW.voucher_id, NEW.invoice_date, NEW.due_date, NEW.party_id, NEW.party_snapshot, NEW.seller_snapshot,
               NEW.gst_registration_id, NEW.seller_gstin, NEW.seller_state_code, NEW.place_of_supply, NEW.tax_regime,
               NEW.taxable_total, NEW.discount_total, NEW.cgst_total, NEW.sgst_total, NEW.utgst_total, NEW.igst_total,
               NEW.round_off, NEW.grand_total, NEW.notes, NEW.terms, NEW.posted_at)
             IS DISTINCT FROM ROW(OLD.tenant_id, OLD.company_id, OLD.direction, OLD.document_type, OLD.note_kind,
               OLD.original_invoice_id, OLD.note_reason, OLD.number,
               OLD.reference_no, OLD.voucher_id, OLD.invoice_date, OLD.due_date, OLD.party_id, OLD.party_snapshot, OLD.seller_snapshot,
               OLD.gst_registration_id, OLD.seller_gstin, OLD.seller_state_code, OLD.place_of_supply, OLD.tax_regime,
               OLD.taxable_total, OLD.discount_total, OLD.cgst_total, OLD.sgst_total, OLD.utgst_total, OLD.igst_total,
               OLD.round_off, OLD.grand_total, OLD.notes, OLD.terms, OLD.posted_at) THEN
            RAISE EXCEPTION 'a posted document can only be cancelled, not edited' USING ERRCODE = '55000';
          END IF;
          IF EXISTS (SELECT 1 FROM payment_allocations a JOIN vouchers v ON v.id = a.voucher_id
                     WHERE a.invoice_id = OLD.id AND v.status = 'posted') THEN
            RAISE EXCEPTION 'cancel the receipts, payments or notes applied to this document first' USING ERRCODE = '55000';
          END IF;
          IF EXISTS (SELECT 1 FROM invoices n WHERE n.original_invoice_id = OLD.id AND n.status = 'posted') THEN
            RAISE EXCEPTION 'cancel the credit / debit notes issued against this document first' USING ERRCODE = '55000';
          END IF;
          RETURN NEW;
        END $$
    """)
    op.execute("""
        CREATE OR REPLACE FUNCTION allocation_check() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE inv invoices%ROWTYPE; vch vouchers%ROWTYPE; applied numeric; note_orig uuid;
        BEGIN
          SELECT * INTO inv FROM invoices WHERE id = NEW.invoice_id;
          SELECT * INTO vch FROM vouchers WHERE id = NEW.voucher_id;
          IF inv.status <> 'posted' THEN RAISE EXCEPTION 'payments can only be applied to a posted document' USING ERRCODE = '23514'; END IF;
          IF inv.note_kind IS NOT NULL THEN RAISE EXCEPTION 'payments cannot be applied to a credit or debit note' USING ERRCODE = '23514'; END IF;
          IF inv.party_id IS DISTINCT FROM vch.party_id THEN RAISE EXCEPTION 'the payment and the document belong to different parties' USING ERRCODE = '23514'; END IF;
          IF NOT ((vch.voucher_code IN ('receipt', 'credit_note') AND inv.direction = 'sale')
               OR (vch.voucher_code IN ('payment', 'debit_note') AND inv.direction = 'purchase')) THEN
            RAISE EXCEPTION 'a % cannot be applied to a % document', vch.voucher_code, inv.direction USING ERRCODE = '23514';
          END IF;
          IF vch.voucher_code IN ('credit_note', 'debit_note') THEN
            SELECT original_invoice_id INTO note_orig FROM invoices WHERE voucher_id = vch.id;
            IF note_orig IS DISTINCT FROM inv.id THEN
              RAISE EXCEPTION 'a note can only be applied to the document it corrects' USING ERRCODE = '23514';
            END IF;
          END IF;
          SELECT COALESCE(sum(a.amount), 0) INTO applied FROM payment_allocations a
            JOIN vouchers v ON v.id = a.voucher_id WHERE a.invoice_id = NEW.invoice_id AND v.status = 'posted';
          IF applied > inv.grand_total THEN
            RAISE EXCEPTION 'payments applied (%) exceed the document total (%)', applied, inv.grand_total USING ERRCODE = '23514';
          END IF;
          RETURN NULL;
        END $$
    """)


def downgrade() -> None:
    # restore the migration-0004 versions of the two functions
    op.execute("""
        CREATE OR REPLACE FUNCTION invoices_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP = 'DELETE' THEN
            IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'only draft documents can be deleted; cancel a posted one' USING ERRCODE = '55000'; END IF;
            RETURN OLD;
          END IF;
          IF OLD.status = 'cancelled' THEN RAISE EXCEPTION 'a cancelled document is frozen' USING ERRCODE = '55000'; END IF;
          IF OLD.status = 'draft' THEN
            IF NEW.status = 'cancelled' THEN RAISE EXCEPTION 'a draft is deleted, not cancelled' USING ERRCODE = '55000'; END IF;
            RETURN NEW;
          END IF;
          IF NEW.status <> 'cancelled' OR ROW(NEW.tenant_id, NEW.company_id, NEW.direction, NEW.document_type, NEW.number,
               NEW.reference_no, NEW.voucher_id, NEW.invoice_date, NEW.due_date, NEW.party_id, NEW.party_snapshot, NEW.seller_snapshot,
               NEW.gst_registration_id, NEW.seller_gstin, NEW.seller_state_code, NEW.place_of_supply, NEW.tax_regime,
               NEW.taxable_total, NEW.discount_total, NEW.cgst_total, NEW.sgst_total, NEW.utgst_total, NEW.igst_total,
               NEW.round_off, NEW.grand_total, NEW.notes, NEW.terms, NEW.posted_at)
             IS DISTINCT FROM ROW(OLD.tenant_id, OLD.company_id, OLD.direction, OLD.document_type, OLD.number,
               OLD.reference_no, OLD.voucher_id, OLD.invoice_date, OLD.due_date, OLD.party_id, OLD.party_snapshot, OLD.seller_snapshot,
               OLD.gst_registration_id, OLD.seller_gstin, OLD.seller_state_code, OLD.place_of_supply, OLD.tax_regime,
               OLD.taxable_total, OLD.discount_total, OLD.cgst_total, OLD.sgst_total, OLD.utgst_total, OLD.igst_total,
               OLD.round_off, OLD.grand_total, OLD.notes, OLD.terms, OLD.posted_at) THEN
            RAISE EXCEPTION 'a posted document can only be cancelled, not edited' USING ERRCODE = '55000';
          END IF;
          IF EXISTS (SELECT 1 FROM payment_allocations a JOIN vouchers v ON v.id = a.voucher_id
                     WHERE a.invoice_id = OLD.id AND v.status = 'posted') THEN
            RAISE EXCEPTION 'cancel the receipts / payments applied to this document first' USING ERRCODE = '55000';
          END IF;
          RETURN NEW;
        END $$
    """)
    op.execute("""
        CREATE OR REPLACE FUNCTION allocation_check() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE inv invoices%ROWTYPE; vch vouchers%ROWTYPE; applied numeric;
        BEGIN
          SELECT * INTO inv FROM invoices WHERE id = NEW.invoice_id;
          SELECT * INTO vch FROM vouchers WHERE id = NEW.voucher_id;
          IF inv.status <> 'posted' THEN RAISE EXCEPTION 'payments can only be applied to a posted document' USING ERRCODE = '23514'; END IF;
          IF inv.party_id IS DISTINCT FROM vch.party_id THEN RAISE EXCEPTION 'the payment and the document belong to different parties' USING ERRCODE = '23514'; END IF;
          IF NOT ((vch.voucher_code = 'receipt' AND inv.direction = 'sale') OR (vch.voucher_code = 'payment' AND inv.direction = 'purchase')) THEN
            RAISE EXCEPTION 'a % cannot be applied to a % document', vch.voucher_code, inv.direction USING ERRCODE = '23514';
          END IF;
          SELECT COALESCE(sum(a.amount), 0) INTO applied FROM payment_allocations a
            JOIN vouchers v ON v.id = a.voucher_id WHERE a.invoice_id = NEW.invoice_id AND v.status = 'posted';
          IF applied > inv.grand_total THEN
            RAISE EXCEPTION 'payments applied (%) exceed the document total (%)', applied, inv.grand_total USING ERRCODE = '23514';
          END IF;
          RETURN NULL;
        END $$
    """)
    op.drop_index('uq_invoices_supplier_ref', table_name='invoices')
    op.create_index('uq_invoices_supplier_ref', 'invoices', ['company_id', 'party_id', sa.literal_column('lower(reference_no)')], unique=True,
                    postgresql_where=sa.text("direction = 'purchase' AND status <> 'cancelled' AND reference_no IS NOT NULL"))
    op.drop_constraint(op.f('ck_invoices_note_direction'), 'invoices', type_='check')
    op.drop_constraint(op.f('ck_invoices_note_has_original'), 'invoices', type_='check')
    op.drop_constraint(op.f('ck_invoices_note_kind'), 'invoices', type_='check')
    op.drop_constraint(op.f('fk_invoices_tenant_id_original_invoice_id_invoices'), 'invoices', type_='foreignkey')
    op.drop_index('ix_invoices_original', table_name='invoices')
    op.drop_column('invoices', 'note_reason')
    op.drop_column('invoices', 'original_invoice_id')
    op.drop_column('invoices', 'note_kind')
    op.execute("DROP POLICY IF EXISTS p_tenant ON bank_clearings")
    op.drop_index(op.f('ix_bank_clearings_tenant_id'), table_name='bank_clearings')
    op.drop_index('ix_bank_clearings_ledger', table_name='bank_clearings')
    op.drop_table('bank_clearings')
