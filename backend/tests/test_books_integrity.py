"""TEST O - The database itself refuses to corrupt the books, tenants cannot see each other's books, numbering has no gaps
under rollback, and concurrent postings cannot over-apply a payment or duplicate a number.

These tests go UNDER the API (raw SQL / ORM as the runtime role `eghai_app`) on purpose: they prove the guarantees do not
depend on the service code being bug-free.
"""
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.core.db import session_scope
from app.core.errors import AppError
from app.models.accounting import FinancialYear, Ledger, VoucherType
from app.models.books import Invoice, Item, JournalLine, PaymentAllocation, Voucher
from app.models.tenancy import Company
from app.schemas.books import JournalIn, SettlementIn
from app.services import fiscal, posting, settlements
from app.services.common import Actor
from tests.helpers import db_exec, onboard, tenant_id_of
from tests.test_books_flow import L, TODAY, mk_bank, mk_customer, mk_item, mk_ledger, ok, sale_body

D = Decimal


@pytest.fixture()
def world(api, plans, unique_email):
    onboard(api, unique_email("owner"), plans["professional"]["id"])
    tid = tenant_id_of(api)
    cust, item, bank = mk_customer(api), mk_item(api), mk_bank(api)
    inv = ok(api.post("/app/sales/invoices", sale_body(cust, [L(item, "2")], post=True)), 201)          # 2360.00
    draft = ok(api.post("/app/sales/invoices", sale_body(cust, [L(item)])), 201)
    receipt = ok(api.post("/app/receipts", {"party_id": cust["id"], "voucher_date": TODAY.isoformat(), "amount": "5000.00",
                                            "account_ledger_id": bank["id"]}), 201)                    # 5000 received, nothing applied
    return {"api": api, "tid": tid, "cust": cust, "item": item, "bank": bank, "inv": inv, "draft": draft, "receipt": receipt}


def expect_db_error(fn, *fragments):
    with pytest.raises(Exception) as e:
        fn()
    msg = str(e.value).lower()
    assert any(f.lower() in msg for f in fragments), f"expected one of {fragments} in: {msg[:400]}"


# ----------------------------------------------------------------------------------------------- helper to write vouchers directly
def raw_voucher(s, *, lines, total=None, line_date=None, number=None, vdate=None):
    """Insert a voucher + journal lines straight through the ORM, bypassing every service."""
    company = s.execute(select(Company)).scalar_one()
    vt = s.execute(select(VoucherType).where(VoucherType.code == "journal")).scalar_one()
    fy = s.execute(select(FinancialYear)).scalars().first()
    vdate = vdate or TODAY
    ledgers = s.execute(select(Ledger).order_by(Ledger.name).limit(2)).scalars().all()
    v = Voucher(tenant_id=company.tenant_id, company_id=company.id, voucher_type_id=vt.id, voucher_code="journal", financial_year_id=fy.id,
                series_key="RAW", number=number or f"RAW-{uuid.uuid4().hex[:8]}", voucher_date=vdate, status="posted",
                total_amount=total if total is not None else sum(d for d, _ in lines))
    s.add(v)
    s.flush()
    for i, (dr, cr) in enumerate(lines, start=1):
        s.add(JournalLine(tenant_id=company.tenant_id, company_id=company.id, voucher_id=v.id, line_no=i, ledger_id=ledgers[i % 2].id,
                          entry_date=line_date or vdate, debit=dr, credit=cr))
    s.flush()
    return v.id


def commit_raw(tid, **kw):
    with session_scope(tenant_id=uuid.UUID(tid)) as s:
        return raw_voucher(s, **kw)


# ----------------------------------------------------------------------------------------------- the database enforces the books
def test_control_a_balanced_raw_voucher_commits(world):
    assert commit_raw(world["tid"], lines=[(D("100"), D("0")), (D("0"), D("100"))])      # proves the helper works, so failures below are real


def test_unbalanced_voucher_is_rejected_at_commit(world):
    expect_db_error(lambda: commit_raw(world["tid"], lines=[(D("100"), D("0")), (D("0"), D("90"))], total=D("100")), "not balanced")


def test_a_voucher_needs_two_lines(world):
    expect_db_error(lambda: commit_raw(world["tid"], lines=[(D("100"), D("0"))], total=D("100")), "at least two")


def test_voucher_total_must_match_its_debits(world):
    expect_db_error(lambda: commit_raw(world["tid"], lines=[(D("100"), D("0")), (D("0"), D("100"))], total=D("150")), "total does not match")


def test_journal_lines_must_carry_the_voucher_date(world):
    expect_db_error(lambda: commit_raw(world["tid"], lines=[(D("100"), D("0")), (D("0"), D("100"))], line_date=date(2020, 1, 1)), "different date")


def test_a_line_cannot_debit_and_credit_at_once_or_be_empty_or_negative(world):
    for lines in ([(D("5"), D("5")), (D("0"), D("0"))], [(D("-5"), D("0")), (D("0"), D("-5"))], [(D("0"), D("0")), (D("0"), D("0"))]):
        expect_db_error(lambda: commit_raw(world["tid"], lines=lines, total=D("1")), "ck_journal_lines", "violates check")


def test_journal_lines_are_append_only(world):
    t = world["tid"]
    expect_db_error(lambda: db_exec("UPDATE journal_lines SET debit = debit + 1", platform=False, tenant_id=t), "permission denied", "append-only")
    expect_db_error(lambda: db_exec("DELETE FROM journal_lines", platform=False, tenant_id=t), "permission denied", "append-only")
    expect_db_error(lambda: db_exec("TRUNCATE journal_lines", platform=False, tenant_id=t), "permission denied", "append-only")


def test_payment_allocations_are_append_only(world):
    t = world["tid"]
    expect_db_error(lambda: db_exec("UPDATE payment_allocations SET amount = 1", platform=False, tenant_id=t), "permission denied", "append-only")
    expect_db_error(lambda: db_exec("DELETE FROM payment_allocations", platform=False, tenant_id=t), "permission denied", "append-only")


def test_vouchers_cannot_be_deleted_or_edited(world):
    t = world["tid"]
    expect_db_error(lambda: db_exec("DELETE FROM vouchers", platform=False, tenant_id=t), "permission denied")
    expect_db_error(lambda: db_exec("UPDATE vouchers SET total_amount = 1", platform=False, tenant_id=t), "can only be cancelled")
    expect_db_error(lambda: db_exec("UPDATE vouchers SET narration = 'tampered'", platform=False, tenant_id=t), "can only be cancelled")
    expect_db_error(lambda: db_exec("UPDATE vouchers SET voucher_date = voucher_date + 1", platform=False, tenant_id=t), "can only be cancelled")


def test_a_voucher_cannot_be_cancelled_without_reversing_its_lines(world):
    expect_db_error(lambda: db_exec("UPDATE vouchers SET status = 'cancelled' WHERE source = 'receipt'", platform=False, tenant_id=world["tid"]),
                    "net to zero")


def test_reversal_lines_without_cancelling_are_rejected(world):
    def attack():
        with session_scope(tenant_id=uuid.UUID(world["tid"])) as s:
            v = s.execute(select(Voucher).where(Voucher.source == "receipt")).scalar_one()
            for ln in s.execute(select(JournalLine).where(JournalLine.voucher_id == v.id)).scalars().all():
                s.add(JournalLine(tenant_id=ln.tenant_id, company_id=ln.company_id, voucher_id=v.id, line_no=ln.line_no + 10, ledger_id=ln.ledger_id,
                                  entry_date=ln.entry_date, debit=ln.credit, credit=ln.debit, is_reversal=True))
    expect_db_error(attack, "not cancelled")


def test_original_lines_cannot_be_added_to_a_committed_voucher(world):
    vid = commit_raw(world["tid"], lines=[(D("100"), D("0")), (D("0"), D("100"))])

    def attack():                                    # a balanced extra pair added later, to inflate a posted voucher
        with session_scope(tenant_id=uuid.UUID(world["tid"])) as s:
            v = s.get(Voucher, vid)
            led = s.execute(select(Ledger).limit(2)).scalars().all()
            s.add(JournalLine(tenant_id=v.tenant_id, company_id=v.company_id, voucher_id=v.id, line_no=50, ledger_id=led[0].id, entry_date=v.voucher_date, debit=D("1"), credit=D("0")))
            s.add(JournalLine(tenant_id=v.tenant_id, company_id=v.company_id, voucher_id=v.id, line_no=51, ledger_id=led[1].id, entry_date=v.voucher_date, debit=D("0"), credit=D("1")))
    expect_db_error(attack, "transaction that creates it")


def test_posted_invoice_is_frozen(world):
    t, inv_id = world["tid"], world["inv"]["id"]
    for sql in ("UPDATE invoices SET grand_total = 1 WHERE id = :i", "UPDATE invoices SET party_id = party_id, notes = 'x' WHERE id = :i",
                "UPDATE invoices SET status = 'draft' WHERE id = :i"):
        expect_db_error(lambda: db_exec(sql, {"i": inv_id}, platform=False, tenant_id=t), "can only be cancelled")
    expect_db_error(lambda: db_exec("UPDATE invoice_lines SET quantity = 99 WHERE invoice_id = :i", {"i": inv_id}, platform=False, tenant_id=t), "cannot change")
    expect_db_error(lambda: db_exec("DELETE FROM invoice_lines WHERE invoice_id = :i", {"i": inv_id}, platform=False, tenant_id=t), "cannot change")
    expect_db_error(lambda: db_exec("DELETE FROM invoices WHERE id = :i", {"i": inv_id}, platform=False, tenant_id=t), "only draft")


def test_a_draft_cannot_skip_to_cancelled_and_a_posted_invoice_needs_a_number(world):
    t = world["tid"]
    expect_db_error(lambda: db_exec("UPDATE invoices SET status = 'cancelled' WHERE id = :i", {"i": world["draft"]["id"]}, platform=False, tenant_id=t), "draft is deleted")
    expect_db_error(lambda: db_exec("UPDATE invoices SET status = 'posted' WHERE id = :i", {"i": world["draft"]["id"]}, platform=False, tenant_id=t),
                    "posted_has_number")


def test_payments_can_never_exceed_the_document_total(world):
    def attack(amount):
        with session_scope(tenant_id=uuid.UUID(world["tid"])) as s:
            v = s.execute(select(Voucher).where(Voucher.source == "receipt")).scalar_one()
            s.add(PaymentAllocation(tenant_id=v.tenant_id, company_id=v.company_id, voucher_id=v.id, invoice_id=uuid.UUID(world["inv"]["id"]), amount=amount))
    expect_db_error(lambda: attack(D("2360.01")), "exceed")
    attack(D("2360.00"))                                                  # exactly the total is fine (control)
    expect_db_error(lambda: attack(D("0.01")), "unique", "duplicate")     # one allocation per voucher / document


def test_payments_cannot_be_applied_to_drafts_or_across_parties(world):
    def attack(invoice_id):
        with session_scope(tenant_id=uuid.UUID(world["tid"])) as s:
            v = s.execute(select(Voucher).where(Voucher.source == "receipt")).scalar_one()
            s.add(PaymentAllocation(tenant_id=v.tenant_id, company_id=v.company_id, voucher_id=v.id, invoice_id=uuid.UUID(invoice_id), amount=D("1.00")))
    expect_db_error(lambda: attack(world["draft"]["id"]), "posted document")
    other = mk_customer(world["api"], "Another Buyer")
    inv2 = ok(world["api"].post("/app/sales/invoices", sale_body(other, [L(world["item"])], post=True)), 201)
    expect_db_error(lambda: attack(inv2["id"]), "different parties")


def test_a_posted_invoice_with_live_receipts_cannot_be_cancelled_at_database_level(world):
    ok(world["api"].post("/app/receipts", {"party_id": world["cust"]["id"], "voucher_date": TODAY.isoformat(), "amount": "100.00",
                                           "account_ledger_id": world["bank"]["id"], "allocations": [{"invoice_id": world["inv"]["id"], "amount": "100.00"}]}), 201)
    expect_db_error(lambda: db_exec("UPDATE invoices SET status = 'cancelled' WHERE id = :i", {"i": world["inv"]["id"]}, platform=False, tenant_id=world["tid"]),
                    "cancel the receipts")


# ----------------------------------------------------------------------------------------------- tenant isolation
BOOK_TABLES = ["parties", "items", "vouchers", "journal_lines", "voucher_counters", "invoices", "invoice_lines"]


def count(table, **ctx):
    return db_exec(f"SELECT count(*) FROM {table}", **ctx)[0][0]


def test_books_are_invisible_to_other_tenants_to_platform_scope_and_to_no_context(world, make_api, plans, unique_email):
    other = make_api()
    onboard(other, unique_email("rival"), plans["professional"]["id"])
    other_tid = tenant_id_of(other)
    for table in BOOK_TABLES:
        assert count(table, platform=False, tenant_id=world["tid"]) > 0, table
        assert count(table, platform=False, tenant_id=other_tid) == 0, f"{table} leaked to another tenant"
        assert count(table, platform=True) == 0, f"{table} readable from platform scope (admin console connection)"
        assert count(table, platform=False) == 0, f"{table} readable without any tenant context"
    assert count("payment_allocations", platform=True) == 0


def test_other_tenants_cannot_read_or_use_my_documents_through_the_api(world, make_api, plans, unique_email):
    rival = make_api()
    onboard(rival, unique_email("rival"), plans["professional"]["id"])
    inv_id, cust_id, item_id = world["inv"]["id"], world["cust"]["id"], world["item"]["id"]
    assert rival.get(f"/app/sales/invoices/{inv_id}").status_code == 404
    assert rival.get(f"/app/customers/{cust_id}").status_code == 404
    assert rival.get(f"/app/items/{item_id}").status_code == 404
    assert rival.get(f"/app/vouchers/{world['receipt']['id']}").status_code == 404
    assert rival.get("/app/sales/invoices").json()["total"] == 0 and rival.get("/app/customers").json()["total"] == 0
    mine = {l["id"] for l in world["api"].get("/app/ledgers").json()["items"]}
    assert not mine & {l["id"] for l in rival.get("/app/ledgers").json()["items"]}                   # not even the standard ledgers are shared
    # using my customer / item / invoice from their books
    mine_rival = mk_customer(rival, "Rival Buyer")
    assert rival.post("/app/sales/invoices", {"party_id": cust_id, "invoice_date": TODAY.isoformat(), "lines": [{"description": "x", "quantity": "1", "rate": "1"}]}).status_code == 422
    assert rival.post("/app/sales/invoices", sale_body(mine_rival, [{"item_id": item_id, "quantity": "1"}])).status_code == 422
    bank = mk_bank(rival, "Rival Bank")
    assert rival.post("/app/receipts", {"party_id": mine_rival["id"], "voucher_date": TODAY.isoformat(), "amount": "10", "account_ledger_id": bank["id"],
                                        "allocations": [{"invoice_id": inv_id, "amount": "10"}]}).status_code == 422
    assert rival.post(f"/app/sales/invoices/{inv_id}/cancel", {"reason": "not yours to cancel"}).status_code == 404
    assert rival.get("/app/reports/ledger-statement", params={"ledger_id": world["bank"]["id"], "from": "2020-01-01", "to": TODAY.isoformat()}).status_code == 404


def test_writing_a_row_into_another_tenant_is_blocked_by_rls(world, make_api, plans, unique_email):
    rival = make_api()
    onboard(rival, unique_email("rival"), plans["professional"]["id"])
    with session_scope(tenant_id=uuid.UUID(world["tid"])) as s:
        company = s.execute(select(Company)).scalar_one()
        victim = (company.tenant_id, company.id)

    def attack():
        with session_scope(tenant_id=uuid.UUID(tenant_id_of(rival))) as s:
            s.add(Item(tenant_id=victim[0], company_id=victim[1], name="planted", unit="Nos"))
    expect_db_error(attack, "row-level security", "row level security")


# ----------------------------------------------------------------------------------------------- numbering and concurrency
def _journal_numbers(tid):
    with session_scope(tenant_id=uuid.UUID(tid)) as s:
        return [v.number for v in s.execute(select(Voucher).where(Voucher.voucher_code == "expense").order_by(Voucher.number)).scalars()]


def test_a_rolled_back_posting_gives_its_number_back(world):
    api = world["api"]
    rent = mk_ledger(api, "Office Rent", "Indirect Expenses")
    exp = {"voucher_date": TODAY.isoformat(), "expense_ledger_id": rent["id"], "paid_from_ledger_id": world["bank"]["id"], "amount": "10.00"}
    ok(api.post("/app/vouchers/expense", exp), 201)

    def take_then_fail():
        with session_scope(tenant_id=uuid.UUID(world["tid"])) as s:
            company = s.execute(select(Company)).scalar_one()
            vt = fiscal.voucher_type(s, company.id, "expense")
            fy = fiscal.financial_year_for_date(s, company, TODAY)
            assert fiscal.take_number(s, company, vt, fy)[1].endswith("/0002")
            raise RuntimeError("simulated failure after the number was taken")
    with pytest.raises(RuntimeError):
        take_then_fail()
    second = ok(api.post("/app/vouchers/expense", exp), 201)
    assert second["number"].endswith("/0002")                      # the failed attempt did not burn a number
    assert [n[-4:] for n in _journal_numbers(world["tid"])] == ["0001", "0002"]


def test_concurrent_postings_get_distinct_gap_free_numbers(world):
    tid = uuid.UUID(world["tid"])
    with session_scope(tenant_id=tid) as s:
        led = s.execute(select(Ledger).order_by(Ledger.name).limit(2)).scalars().all()
        company = s.execute(select(Company)).scalar_one()
        ids = (company.id, led[0].id, led[1].id)

    def post(_):
        with session_scope(tenant_id=tid) as s:
            company = s.get(Company, ids[0])
            v = posting.post_voucher(s, actor=Actor("system"), company=company, code="journal", voucher_date=TODAY,
                                     lines=[posting.Line(ids[1], debit=D("10.00")), posting.Line(ids[2], credit=D("10.00"))])
            return v.number

    with ThreadPoolExecutor(max_workers=8) as pool:
        numbers = list(pool.map(post, range(24)))
    assert len(set(numbers)) == 24
    assert sorted(int(n.rsplit("/", 1)[1]) for n in numbers) == list(range(1, 25))


def test_two_simultaneous_payments_cannot_both_be_applied_to_the_same_invoice(world):
    tid = uuid.UUID(world["tid"])
    inv_id = uuid.UUID(world["inv"]["id"])                           # 2360.00 due
    with session_scope(tenant_id=tid) as s:
        company = s.execute(select(Company)).scalar_one()
        ids = (company.id, uuid.UUID(world["cust"]["id"]), uuid.UUID(world["bank"]["id"]))

    def pay(_):
        try:
            with session_scope(tenant_id=tid) as s:
                company = s.get(Company, ids[0])
                data = SettlementIn(party_id=ids[1], voucher_date=TODAY, amount=D("2000.00"), account_ledger_id=ids[2],
                                    allocations=[{"invoice_id": inv_id, "amount": D("2000.00")}])
                settlements.record_settlement(s, actor=Actor("system"), company=company, kind="receipt", data=data, meta=None)
            return "ok"
        except AppError as e:
            return e.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted(pool.map(pay, range(2)))
    assert results == ["ok", "validation_error"], results             # the second waited for the first, then saw only 360.00 left
    with session_scope(tenant_id=tid) as s:
        applied = sum(a.amount for a in s.execute(select(PaymentAllocation).where(PaymentAllocation.invoice_id == inv_id)).scalars())
        assert applied == D("2000.00")
