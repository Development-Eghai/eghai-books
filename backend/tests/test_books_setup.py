"""TEST Q - Bookkeeping set-up and control: account groups, numbering series, closing a financial year, bank reconciliation."""
import re
from datetime import timedelta

from tests.test_books_flow import (  # noqa: F401  (biz is a fixture)
    L, TODAY, biz, ledger_balance, mk_bank, mk_customer, mk_item, mk_ledger, ok, sale_body,
)
from tests.helpers import onboard, tenant_id_of


# ----------------------------------------------------------------------------------------------- account groups
def groups(api):
    return {g["name"]: g for g in api.get("/app/account-groups").json()["items"]}


def test_custom_groups_inherit_their_nature_and_are_protected_by_rules(biz):
    g = groups(biz)
    new = ok(biz.post("/app/account-groups", {"name": "Marketing", "parent_id": g["Indirect Expenses"]["id"]}), 201)
    assert new["nature"] == "expense" and new["is_system"] is False and new["affects_gross_profit"] is False and new["ledger_count"] == 0
    led = biz.post("/app/ledgers", {"name": "Google Ads", "group_id": new["id"]})
    assert led.status_code == 201 and led.json()["group"]["nature"] == "expense"
    assert biz.delete(f"/app/account-groups/{new['id']}").status_code == 409                          # has a ledger
    assert biz.post("/app/account-groups", {"name": "marketing", "parent_id": g["Indirect Expenses"]["id"]}).status_code == 422   # duplicate
    assert biz.post("/app/account-groups", {"name": "Under Debtors", "parent_id": g["Sundry Debtors"]["id"]}).status_code == 422
    assert biz.post("/app/account-groups", {"name": "No Parent"}).status_code == 422
    assert biz.put(f"/app/account-groups/{g['Sales Accounts']['id']}", {"name": "Revenue", "parent_id": g["Indirect Expenses"]["id"]}).status_code == 409  # standard
    assert biz.delete(f"/app/account-groups/{g['Sales Accounts']['id']}").status_code == 409
    renamed = ok(biz.put(f"/app/account-groups/{new['id']}", {"name": "Marketing & Ads", "parent_id": g["Indirect Expenses"]["id"]}))
    assert renamed["name"] == "Marketing & Ads"
    sub = ok(biz.post("/app/account-groups", {"name": "Online", "parent_id": new["id"]}), 201)
    assert biz.delete(f"/app/account-groups/{new['id']}").status_code == 409                          # has a sub-group
    assert biz.delete(f"/app/account-groups/{sub['id']}").status_code == 204


def test_a_custom_group_rolls_up_into_the_right_profit_and_loss_section(biz):
    g = groups(biz)
    new = ok(biz.post("/app/account-groups", {"name": "Marketing", "parent_id": g["Indirect Expenses"]["id"]}), 201)
    led = ok(biz.post("/app/ledgers", {"name": "Google Ads", "group_id": new["id"]}), 201)
    bank = mk_bank(biz, opening="5000.00")
    ok(biz.post("/app/vouchers/expense", {"voucher_date": TODAY.isoformat(), "expense_ledger_id": led["id"], "paid_from_ledger_id": bank["id"], "amount": "800"}), 201)
    pl = ok(biz.get("/app/reports/profit-loss", params={"from": (TODAY - timedelta(days=30)).isoformat(), "to": TODAY.isoformat()}))
    ind = next(s for s in pl["sections"] if s["name"] == "Indirect Expenses")
    assert ind["total"] == "800.00" and ind["rows"][0]["name"] == "Google Ads" and ind["rows"][0]["group"] == "Marketing"


# ----------------------------------------------------------------------------------------------- numbering series
def series(api, code):
    return next(v for v in api.get("/app/voucher-types").json()["items"] if v["code"] == code)


def test_numbering_series_can_be_customised_until_used(biz):
    s = series(biz, "sales")
    assert s["prefix"] == "INV" and s["used_count"] == 0 and re.fullmatch(r"INV/\d{2}-\d{2}/0001", s["next_number"]) and s["max_length"] == 16
    upd = ok(biz.put(f"/app/voucher-types/{s['id']}", {"prefix": "TAX", "suffix": "", "padding": 3, "start_number": 100, "reset_period": "yearly"}))
    assert re.fullmatch(r"TAX/\d{2}-\d{2}/100", upd["next_number"])
    c, cam = mk_customer(biz), mk_item(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True)), 201)
    assert re.fullmatch(r"TAX/\d{2}-\d{2}/100", inv["number"])                                            # the new series is really used
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True)), 201)
    assert re.fullmatch(r"TAX/\d{2}-\d{2}/102", series(biz, "sales")["next_number"]) and series(biz, "sales")["used_count"] == 2
    # once used, the start number and the yearly restart are locked; prefix / digits may still change for future documents
    r = biz.put(f"/app/voucher-types/{s['id']}", {"prefix": "TAX", "suffix": "", "padding": 3, "start_number": 1, "reset_period": "yearly"})
    assert r.status_code == 409
    r = biz.put(f"/app/voucher-types/{s['id']}", {"prefix": "TAX", "suffix": "", "padding": 3, "start_number": 100, "reset_period": "never"})
    assert r.status_code == 409
    ok(biz.put(f"/app/voucher-types/{s['id']}", {"prefix": "BILL", "suffix": "", "padding": 4, "start_number": 100, "reset_period": "yearly"}))
    assert ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True)), 201)["number"].startswith("BILL/")


def test_numbering_series_enforces_the_gst_length_limit_and_valid_characters(biz):
    s = series(biz, "sales")
    r = biz.put(f"/app/voucher-types/{s['id']}", {"prefix": "ABCDEF", "padding": 8, "start_number": 1, "reset_period": "yearly"})
    assert r.status_code == 422 and "16 characters" in r.json()["error"]["fields"]["prefix"]
    assert biz.put(f"/app/voucher-types/{s['id']}", {"prefix": "A/B", "padding": 4}).status_code == 422
    assert biz.put(f"/app/voucher-types/{s['id']}", {"prefix": "INV", "padding": 9}).status_code == 422
    # the 16-character limit is a rule for GST documents only: a journal may use a longer series
    j = series(biz, "journal")
    upd = ok(biz.put(f"/app/voucher-types/{j['id']}", {"prefix": "JRNL", "suffix": "", "padding": 8, "start_number": 1, "reset_period": "never"}))
    assert upd["gst_document"] is False and upd["next_number"] == "JRNL/00000001"


# ----------------------------------------------------------------------------------------------- financial year close
def test_closing_a_financial_year_locks_it_and_reopening_needs_a_reason(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    old = (TODAY - timedelta(days=400)).isoformat()
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], invoice_date=old, post=True)), 201)
    years = biz.get("/app/financial-years").json()
    cur = next(y for y in years["items"] if y["is_current"])
    prev = next(y for y in years["items"] if y["starts_on"] <= old <= y["ends_on"])
    assert cur["can_close"] is False and prev["can_close"] is True and prev["voucher_count"] == 1
    assert biz.post(f"/app/financial-years/{cur['id']}/close").status_code == 409                       # not ended yet
    ok(biz.post(f"/app/financial-years/{prev['id']}/close"))
    assert biz.post(f"/app/financial-years/{prev['id']}/close").status_code == 409                      # already closed
    r = biz.post("/app/sales/invoices", sale_body(c, [L(cam)], invoice_date=old, post=True))
    assert r.status_code == 409 and "closed" in r.json()["error"]["message"]                            # nothing can be posted into it
    r = biz.post(f"/app/sales/invoices/{inv['id']}/cancel", {"reason": "try to cancel in a closed year"})
    assert r.status_code == 409 and "closed" in r.json()["error"]["message"]
    assert biz.post(f"/app/financial-years/{prev['id']}/reopen", {"reason": "no"}).status_code == 422
    ok(biz.post(f"/app/financial-years/{prev['id']}/reopen", {"reason": "Auditor asked for a correction"}))
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], invoice_date=old, post=True)), 201)       # open again
    assert biz.post(f"/app/financial-years/{prev['id']}/reopen", {"reason": "already open here"}).status_code == 409


# ----------------------------------------------------------------------------------------------- bank reconciliation
def recon(api, ledger_id, **params):
    r = api.get("/app/banking/reconcile", params={"ledger_id": ledger_id, **params})
    assert r.status_code == 200, r.text
    return r.json()


def test_bank_reconciliation_end_to_end(biz):
    bank = mk_bank(biz, opening="10000.00")
    c, cam = mk_customer(biz), mk_item(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "3")], post=True)), 201)             # 3540
    ok(biz.post("/app/receipts", {"party_id": c["id"], "voucher_date": TODAY.isoformat(), "amount": "3000.00", "account_ledger_id": bank["id"],
                                  "mode": "bank_transfer", "reference": "NEFT77", "allocations": [{"invoice_id": inv["id"], "amount": "3000.00"}]}), 201)
    rent = mk_ledger(biz, "Office Rent", "Indirect Expenses")
    ex = ok(biz.post("/app/vouchers/expense", {"voucher_date": TODAY.isoformat(), "expense_ledger_id": rent["id"], "paid_from_ledger_id": bank["id"],
                                               "amount": "700.00", "reference": "CHQ 000123"}), 201)

    accts = biz.get("/app/banking/accounts").json()["items"]
    assert [a["name"] for a in accts] == ["HDFC Current A/c"] and accts[0]["uncleared_entries"] == 2 and accts[0]["book_balance"] == {"amount": "12300.00", "side": "Dr"}

    v = recon(biz, bank["id"])
    assert (v["opening_balance"]["amount"], v["cleared_balance"]["amount"], v["uncleared_deposits"], v["uncleared_payments"]) == ("10000.00", "10000.00", "3000.00", "700.00")
    assert v["book_balance"] == {"amount": "12300.00", "side": "Dr"} and len(v["rows"]) == 2 and all(r["cleared_on"] is None for r in v["rows"])
    receipt_line = next(r for r in v["rows"] if r["debit"] == "3000.00")
    expense_line = next(r for r in v["rows"] if r["credit"] == "700.00")
    assert receipt_line["reference"] == "NEFT77" and expense_line["reference"] == "CHQ 000123"

    # the statement shows the 3000 deposit but the cheque has not been presented yet
    ok(biz.post("/app/banking/clear", {"ledger_id": bank["id"], "items": [{"line_id": receipt_line["line_id"], "cleared_on": TODAY.isoformat()}]}))
    v = recon(biz, bank["id"], statement_balance="13000.00")
    assert v["cleared_balance"]["amount"] == "13000.00" and v["difference"] == "0.00" and v["reconciled"] is True
    assert v["uncleared_deposits"] == "0.00" and v["uncleared_payments"] == "700.00" and len(v["rows"]) == 1
    v = recon(biz, bank["id"], statement_balance="12999.00")
    assert v["difference"] == "-1.00" and v["reconciled"] is False                                         # off by a rupee, and we say so
    assert [r["cleared_on"] for r in recon(biz, bank["id"], show="cleared")["rows"]] == [TODAY.isoformat()]
    assert len(recon(biz, bank["id"], show="all")["rows"]) == 2

    # the cheque clears too
    ok(biz.post("/app/banking/clear", {"ledger_id": bank["id"], "items": [{"line_id": expense_line["line_id"], "cleared_on": TODAY.isoformat()}]}))
    v = recon(biz, bank["id"], statement_balance="12300.00")
    assert v["reconciled"] is True and v["cleared_balance"]["amount"] == "12300.00" and v["rows"] == []
    assert biz.get("/app/banking/accounts").json()["items"][0]["uncleared_entries"] == 0

    # mistakes are refused
    one = {"ledger_id": bank["id"], "items": [{"line_id": receipt_line["line_id"], "cleared_on": TODAY.isoformat()}]}
    assert biz.post("/app/banking/clear", one).status_code == 422                                           # already cleared
    tomorrow = (TODAY + timedelta(days=1)).isoformat()
    assert biz.post("/app/banking/clear", {"ledger_id": bank["id"], "items": [{"line_id": 1, "cleared_on": tomorrow}]}).status_code == 422
    assert biz.post("/app/banking/clear", {"ledger_id": bank["id"], "items": []}).status_code == 422
    cash = next(l for l in biz.get("/app/ledgers", params={"q": "Cash"}).json()["items"] if l["system_key"] == "cash")
    assert biz.get("/app/banking/reconcile", params={"ledger_id": cash["id"]}).status_code == 404         # cash is not a bank account

    ok(biz.post("/app/banking/unclear", {"ledger_id": bank["id"], "line_ids": [expense_line["line_id"]]}))
    v = recon(biz, bank["id"])
    assert v["uncleared_payments"] == "700.00" and v["cleared_balance"]["amount"] == "13000.00"


def test_cancelled_entries_drop_out_of_the_reconciliation_and_other_tenants_cannot_use_it(biz, make_api, plans, unique_email):
    bank = mk_bank(biz, opening="1000.00")
    rent = mk_ledger(biz, "Office Rent", "Indirect Expenses")
    ex = ok(biz.post("/app/vouchers/expense", {"voucher_date": TODAY.isoformat(), "expense_ledger_id": rent["id"], "paid_from_ledger_id": bank["id"], "amount": "250"}), 201)
    assert len(recon(biz, bank["id"])["rows"]) == 1
    ok(biz.post(f"/app/vouchers/{ex['id']}/cancel", {"reason": "Posted to the wrong account"}))
    v = recon(biz, bank["id"])
    assert v["rows"] == [] and v["book_balance"]["amount"] == "1000.00" and v["uncleared_payments"] == "0.00"   # original + reversal net to zero
    assert biz.get("/app/banking/accounts").json()["items"][0]["uncleared_entries"] == 0                       # the list agrees with this view
    rival = make_api()
    onboard(rival, unique_email("rival"), plans["professional"]["id"])
    assert rival.get("/app/banking/reconcile", params={"ledger_id": bank["id"]}).status_code == 404
    assert rival.post("/app/banking/clear", {"ledger_id": bank["id"], "items": [{"line_id": 1, "cleared_on": TODAY.isoformat()}]}).status_code == 404
