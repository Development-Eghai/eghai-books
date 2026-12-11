"""TEST R - Data export: the whole set of books as a zip of CSVs, available to authorised roles even when the licence is read-only."""
import csv
import io
import zipfile

from tests.test_books_flow import L, TODAY, biz, mk_bank, mk_customer, mk_item, ok, sale_body  # noqa: F401


def read_zip(r):
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "application/zip" and "attachment" in r.headers["content-disposition"]
    z = zipfile.ZipFile(io.BytesIO(r.content))
    return {n: list(csv.reader(io.StringIO(z.read(n).decode("utf-8-sig")))) for n in z.namelist() if n.endswith(".csv")}, z


def test_export_contains_every_record_with_exact_amounts(biz):
    c = mk_customer(biz, "=cmd|' /C calc'!A0")                        # a hostile name: must not become a spreadsheet formula
    cam, bank = mk_item(biz), mk_bank(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "2")], post=True)), 201)
    ok(biz.post("/app/receipts", {"party_id": c["id"], "voucher_date": TODAY.isoformat(), "amount": "1000.00", "account_ledger_id": bank["id"],
                                  "allocations": [{"invoice_id": inv["id"], "amount": "1000.00"}]}), 201)
    ok(biz.post(f"/app/sales/invoices/{ok(biz.post('/app/sales/invoices', sale_body(c, [L(cam)], post=True)), 201)['id']}/cancel", {"reason": "Entered twice"}))
    files, z = read_zip(biz.get("/app/export/books"))
    assert {"ledgers.csv", "customers.csv", "suppliers.csv", "items.csv", "vouchers.csv", "journal_lines.csv", "invoices.csv", "invoice_lines.csv",
            "payment_allocations.csv", "financial_years.csv", "bank_clearings.csv", "account_groups.csv"} <= set(files) and "README.txt" in z.namelist()
    inv_rows = files["invoices.csv"]
    assert inv_rows[0][:4] == ["number", "kind", "direction", "status"] and len(inv_rows) == 3                         # header + posted + cancelled
    assert {r[3] for r in inv_rows[1:]} == {"posted", "cancelled"}
    posted = next(r for r in inv_rows[1:] if r[3] == "posted")
    assert posted[inv_rows[0].index("total")] == "2360.00" and posted[inv_rows[0].index("cgst")] == "180.00"
    jl = files["journal_lines.csv"]
    h = jl[0]
    debit = sum(float(r[h.index("debit")]) for r in jl[1:])
    credit = sum(float(r[h.index("credit")]) for r in jl[1:])
    assert round(debit, 2) == round(credit, 2) and debit > 0                                                           # the exported journal balances
    assert [r[0] for r in files["customers.csv"][1:]] == ["'=cmd|' /C calc'!A0"]                                       # formula neutralised
    assert len(files["payment_allocations.csv"]) == 2 and files["payment_allocations.csv"][1][-1] == "1000.00"


def test_export_needs_permission_and_is_audited(biz, make_api, unique_email):
    from tests.helpers import extract_link_token, latest_mail, register, verify_with_otp
    assert biz.get("/app/export/books").status_code == 200
    assert any(l["action"] == "data.exported" for l in biz.get("/app/audit-logs").json()["items"])
    email = unique_email("sales")
    assert biz.post("/app/users/invite", {"email": email, "role": "salesperson"}).status_code == 201
    token = extract_link_token(latest_mail(biz, email, "user_invitation")["body"])
    sp = make_api()
    register(sp, email)
    verify_with_otp(sp, email)
    assert sp.post("/app/invitations/accept", {"token": token}).status_code == 200
    assert sp.get("/app/export/books").status_code == 403                    # sales staff cannot take the books away
    assert make_api().get("/app/export/books").status_code == 401
