"""row level security and accounting integrity triggers for the books tables

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-10

Security- and money-critical. The application must not be the only thing standing between a bug and a corrupt ledger,
so the rules below are enforced inside PostgreSQL:

* Tenant isolation: ENABLE + FORCE row level security, `tenant` policy only (NEVER platform scope: eGhai staff cannot
  read or write a client's books through the admin console connection).
* journal_lines and payment_allocations are append-only (privileges revoked + triggers).
* Every voucher balances (sum debit = sum credit), has >= 2 lines, lines carry the voucher's date and company, and its
  total_amount equals the sum of its original debits. Checked at COMMIT (deferred constraint triggers).
* Original lines may only be written in the transaction that created the voucher.
* A posted voucher can only become 'cancelled' (every other column frozen), cancelled vouchers are frozen, vouchers are
  never deleted, and a cancelled voucher must net to zero on every ledger.
* Invoices: draft -> posted -> cancelled only; posted documents are frozen except for cancellation; only drafts can be
  deleted; an invoice with live receipts/payments cannot be cancelled. Invoice lines change only while the invoice is
  a draft.
* Allocations: only against a posted invoice of the right direction and the same party, never beyond its total.
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0004"
down_revision: Union[str, None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

APP_ROLE = "eghai_app"
TABLES = ["parties", "items", "vouchers", "journal_lines", "voucher_counters", "invoices", "invoice_lines", "payment_allocations"]


def upgrade() -> None:
    # ------------------------------------------------------------------ RLS (tenant policy only)
    for t in TABLES:
        op.execute(f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {t} FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY p_tenant ON {t} FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())")

    # ------------------------------------------------------------------ append-only tables
    for t in ("journal_lines", "payment_allocations"):
        op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON {t} FROM {APP_ROLE}")
        op.execute(f"CREATE TRIGGER {t}_no_update_delete BEFORE UPDATE OR DELETE ON {t} FOR EACH ROW EXECUTE FUNCTION forbid_mutation()")
        op.execute(f"CREATE TRIGGER {t}_no_truncate BEFORE TRUNCATE ON {t} FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation()")
    op.execute(f"REVOKE DELETE, TRUNCATE ON vouchers FROM {APP_ROLE}")

    # ------------------------------------------------------------------ voucher integrity (checked at commit)
    op.execute("""
        CREATE FUNCTION voucher_check_integrity(vid uuid) RETURNS void LANGUAGE plpgsql AS $$
        DECLARE
          v vouchers%ROWTYPE;
          n int; dr numeric; cr numeric; orig_dr numeric; bad int;
        BEGIN
          SELECT * INTO v FROM vouchers WHERE id = vid;
          IF NOT FOUND THEN RETURN; END IF;
          SELECT count(*), COALESCE(sum(debit), 0), COALESCE(sum(credit), 0),
                 COALESCE(sum(debit) FILTER (WHERE NOT is_reversal), 0),
                 count(*) FILTER (WHERE entry_date <> v.voucher_date OR company_id <> v.company_id)
            INTO n, dr, cr, orig_dr, bad
            FROM journal_lines WHERE voucher_id = vid;
          IF n < 2 THEN RAISE EXCEPTION 'voucher % must have at least two journal lines', v.number USING ERRCODE = '23514'; END IF;
          IF dr <> cr THEN RAISE EXCEPTION 'voucher % is not balanced (debit % <> credit %)', v.number, dr, cr USING ERRCODE = '23514'; END IF;
          IF bad > 0 THEN RAISE EXCEPTION 'voucher % has journal lines with a different date or company', v.number USING ERRCODE = '23514'; END IF;
          IF orig_dr <> v.total_amount THEN
            RAISE EXCEPTION 'voucher % total does not match its debit lines', v.number USING ERRCODE = '23514';
          END IF;
          IF v.status <> 'cancelled' AND EXISTS (SELECT 1 FROM journal_lines WHERE voucher_id = vid AND is_reversal) THEN
            RAISE EXCEPTION 'voucher % has reversal lines but is not cancelled', v.number USING ERRCODE = '23514';
          END IF;
          IF v.status = 'cancelled' THEN
            SELECT count(*) INTO bad FROM (
              SELECT ledger_id FROM journal_lines WHERE voucher_id = vid GROUP BY ledger_id HAVING sum(debit) <> sum(credit)
            ) s;
            IF bad > 0 THEN RAISE EXCEPTION 'cancelled voucher % must net to zero on every ledger', v.number USING ERRCODE = '23514'; END IF;
          END IF;
        END $$
    """)
    op.execute("""
        CREATE FUNCTION voucher_integrity_trg() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_TABLE_NAME = 'journal_lines' THEN PERFORM voucher_check_integrity(NEW.voucher_id);
          ELSE PERFORM voucher_check_integrity(NEW.id); END IF;
          RETURN NULL;
        END $$
    """)
    op.execute("CREATE CONSTRAINT TRIGGER journal_lines_integrity AFTER INSERT ON journal_lines DEFERRABLE INITIALLY DEFERRED "
               "FOR EACH ROW EXECUTE FUNCTION voucher_integrity_trg()")
    op.execute("CREATE CONSTRAINT TRIGGER vouchers_integrity AFTER INSERT OR UPDATE ON vouchers DEFERRABLE INITIALLY DEFERRED "
               "FOR EACH ROW EXECUTE FUNCTION voucher_integrity_trg()")

    # original (non-reversal) lines only in the transaction that created the voucher
    op.execute("""
        CREATE FUNCTION journal_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE v_status text; created_here boolean;
        BEGIN
          SELECT status, (xmin::text::bigint = (txid_current() & 4294967295)) INTO v_status, created_here
            FROM vouchers WHERE id = NEW.voucher_id;
          IF NOT FOUND THEN RAISE EXCEPTION 'journal line without a voucher' USING ERRCODE = '23503'; END IF;
          IF NOT NEW.is_reversal AND NOT created_here THEN
            RAISE EXCEPTION 'lines can only be added to a voucher in the transaction that creates it' USING ERRCODE = '55000';
          END IF;
          RETURN NEW;
        END $$
    """)
    op.execute("CREATE TRIGGER journal_lines_before_insert BEFORE INSERT ON journal_lines FOR EACH ROW EXECUTE FUNCTION journal_lines_guard()")

    op.execute("""
        CREATE FUNCTION vouchers_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'vouchers are never deleted; cancel them instead' USING ERRCODE = '55000'; END IF;
          IF OLD.status = 'cancelled' THEN RAISE EXCEPTION 'a cancelled voucher is frozen' USING ERRCODE = '55000'; END IF;
          IF NEW.status <> 'cancelled' OR ROW(NEW.tenant_id, NEW.company_id, NEW.voucher_type_id, NEW.voucher_code,
               NEW.financial_year_id, NEW.series_key, NEW.number, NEW.voucher_date, NEW.party_id, NEW.narration,
               NEW.reference, NEW.total_amount, NEW.source, NEW.posted_by, NEW.posted_at)
             IS DISTINCT FROM ROW(OLD.tenant_id, OLD.company_id, OLD.voucher_type_id, OLD.voucher_code,
               OLD.financial_year_id, OLD.series_key, OLD.number, OLD.voucher_date, OLD.party_id, OLD.narration,
               OLD.reference, OLD.total_amount, OLD.source, OLD.posted_by, OLD.posted_at) THEN
            RAISE EXCEPTION 'a posted voucher can only be cancelled, not edited' USING ERRCODE = '55000';
          END IF;
          RETURN NEW;
        END $$
    """)
    op.execute("CREATE TRIGGER vouchers_before_change BEFORE UPDATE OR DELETE ON vouchers FOR EACH ROW EXECUTE FUNCTION vouchers_guard()")

    # ------------------------------------------------------------------ invoices
    op.execute("""
        CREATE FUNCTION invoices_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
    op.execute("CREATE TRIGGER invoices_before_change BEFORE UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION invoices_guard()")

    op.execute("""
        CREATE FUNCTION invoice_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE s text; iid uuid;
        BEGIN
          iid := CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END;
          SELECT status INTO s FROM invoices WHERE id = iid;
          IF NOT FOUND THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;  -- parent being deleted (cascade)
          IF s <> 'draft' THEN RAISE EXCEPTION 'lines of a posted or cancelled document cannot change' USING ERRCODE = '55000'; END IF;
          RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
        END $$
    """)
    op.execute("CREATE TRIGGER invoice_lines_before_change BEFORE INSERT OR UPDATE OR DELETE ON invoice_lines "
               "FOR EACH ROW EXECUTE FUNCTION invoice_lines_guard()")

    # ------------------------------------------------------------------ allocations
    op.execute("""
        CREATE FUNCTION allocation_check() RETURNS trigger LANGUAGE plpgsql AS $$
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
    op.execute("CREATE CONSTRAINT TRIGGER payment_allocations_check AFTER INSERT ON payment_allocations DEFERRABLE INITIALLY DEFERRED "
               "FOR EACH ROW EXECUTE FUNCTION allocation_check()")


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS payment_allocations_check ON payment_allocations")
    op.execute("DROP FUNCTION IF EXISTS allocation_check()")
    op.execute("DROP TRIGGER IF EXISTS invoice_lines_before_change ON invoice_lines")
    op.execute("DROP FUNCTION IF EXISTS invoice_lines_guard()")
    op.execute("DROP TRIGGER IF EXISTS invoices_before_change ON invoices")
    op.execute("DROP FUNCTION IF EXISTS invoices_guard()")
    op.execute("DROP TRIGGER IF EXISTS vouchers_before_change ON vouchers")
    op.execute("DROP FUNCTION IF EXISTS vouchers_guard()")
    op.execute("DROP TRIGGER IF EXISTS journal_lines_before_insert ON journal_lines")
    op.execute("DROP FUNCTION IF EXISTS journal_lines_guard()")
    op.execute("DROP TRIGGER IF EXISTS vouchers_integrity ON vouchers")
    op.execute("DROP TRIGGER IF EXISTS journal_lines_integrity ON journal_lines")
    op.execute("DROP FUNCTION IF EXISTS voucher_integrity_trg()")
    op.execute("DROP FUNCTION IF EXISTS voucher_check_integrity(uuid)")
    for t in ("journal_lines", "payment_allocations"):
        op.execute(f"DROP TRIGGER IF EXISTS {t}_no_update_delete ON {t}")
        op.execute(f"DROP TRIGGER IF EXISTS {t}_no_truncate ON {t}")
    for t in TABLES:
        op.execute(f"DROP POLICY IF EXISTS p_tenant ON {t}")
        op.execute(f"ALTER TABLE {t} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {t} DISABLE ROW LEVEL SECURITY")
