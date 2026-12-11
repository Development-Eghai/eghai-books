"""TEST S - Stock: quantities move only with posted documents, weighted-average valuation, opening stock and adjustments,
stock in the P&L / balance sheet, and the database refusing edits, deletions and stray movements.

Worked example: bill 10 @ 400 + bill 10 @ 500 -> 20 units, average 450, value 9000. Sell 5 -> 15 (6750).
Sales return 1 -> 16 (7200). Purchase return 2 -> 14 (6300).
"""
import uuid

import pytest

from tests.helpers import db_exec, tenant_id_of
from tests.test_books_flow import (  # noqa: F401  (biz is a fixture)
    L, TODAY, TOMORROW, Y_AGO, biz, mk_customer, mk_item, mk_supplier, ok, sale_body,
)


def bill(api, s, lines, ref):
    return ok(api.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": ref, "post": True,
                                                "lines": lines}), 201)


def note(inv, lines, reason="sales_return"):
    return {"party_id": inv["party_id"], "invoice_date": TODAY.isoformat(), "original_invoice_id": inv["id"], "note_reason": reason,
            "lines": lines, "post": True}


def row(api, item, **params):
    return next(r for r in ok(api.get("/app/stock/summary", params=params))["rows"] if r["item_id"] == item["id"])


def adjust(api, lines, kind="adjustment", code=201, **kw):
    r = api.post("/app/stock/adjustments", {"adjustment_date": TODAY.isoformat(), "kind": kind, "reason": kw.pop("reason", "Stock count"),
                                            "lines": lines, **kw})
    assert r.status_code == code, r.text
    return r.json()


def test_stock_moves_with_bills_invoices_and_returns_at_weighted_average(biz):
    s, c, cam = mk_supplier(biz), mk_customer(biz), mk_item(biz)
    svc = mk_item(biz, "Installation", kind="service", hsn_sac="998734")
    b1 = bill(biz, s, [{"item_id": cam["id"], "quantity": "10", "rate": "400"}], "B1")
    bill(biz, s, [{"item_id": cam["id"], "quantity": "10", "rate": "500"}], "B2")
    r = row(biz, cam)
    assert (r["quantity"], r["average_cost"], r["value"]) == ("20", "450.00", "9000.00")
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "5"), L(svc, "1")], post=True)), 201)
    assert (row(biz, cam)["quantity"], row(biz, cam)["value"]) == ("15", "6750.00")
    assert all(x["item_id"] != svc["id"] for x in ok(biz.get("/app/stock/summary"))["rows"])        # services carry no stock
    ok(biz.post("/app/sales/credit-notes", note(inv, [L(cam, "1")])), 201)                             # goods returned
    ok(biz.post("/app/sales/credit-notes", note(inv, [L(cam, "1", rate="100")], "post_sale_discount")), 201)   # no goods move
    assert (row(biz, cam)["quantity"], row(biz, cam)["value"]) == ("16", "7200.00")
    dn = ok(biz.post("/app/purchases/debit-notes", note(b1, [{"item_id": cam["id"], "quantity": "2", "rate": "400"}])), 201)
    assert (row(biz, cam)["quantity"], row(biz, cam)["value"]) == ("14", "6300.00")
    listed = next(i for i in ok(biz.get("/app/items"))["items"] if i["id"] == cam["id"])
    assert listed["stock_qty"] == "14"
    ok(biz.post(f"/app/purchases/debit-notes/{dn['id']}/cancel", {"reason": "Supplier refused the return"}))
    assert (row(biz, cam)["quantity"], row(biz, cam)["value"]) == ("16", "7200.00")
    led = ok(biz.get(f"/app/stock/items/{cam['id']}/ledger", params={"date_from": TODAY.isoformat(), "date_to": TODAY.isoformat()}))
    assert led["opening"] == {"quantity": "0", "value": "0.00"} and len(led["rows"]) == 6
    assert led["rows"][-1]["document"]["label"].endswith("cancelled") and led["closing"]["quantity"] == "16"
    assert (led["totals"]["qty_in"], led["totals"]["qty_out"]) == ("23", "7")
    # drafts do not move stock
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "3")])), 201)
    assert row(biz, cam)["quantity"] == "16"
    # a product with stock entries cannot quietly become a service
    r = biz.put(f"/app/items/{cam['id']}", {**{k: cam[k] for k in ("name", "unit", "gst_rate", "sale_price", "purchase_price")},
                                            "kind": "service", "hsn_sac": "998734"})
    assert r.status_code == 422 and "kind" in r.json()["error"]["fields"]


def test_cancelling_a_sale_puts_the_stock_back(biz):
    s, c, cam = mk_supplier(biz), mk_customer(biz), mk_item(biz)
    bill(biz, s, [{"item_id": cam["id"], "quantity": "4", "rate": "500"}], "B1")
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "3")], post=True)), 201)
    assert row(biz, cam)["quantity"] == "1"
    ok(biz.post(f"/app/sales/invoices/{inv['id']}/cancel", {"reason": "Raised in error"}))
    assert (row(biz, cam)["quantity"], row(biz, cam)["value"]) == ("4", "2000.00")


def test_low_stock_and_negative_stock_are_flagged(biz):
    c = mk_customer(biz)
    cam = mk_item(biz, reorder_level="5")
    assert cam["reorder_level"] == "5"
    adjust(biz, [{"item_id": cam["id"], "quantity": "6", "unit_cost": "100"}], kind="opening", reason="Opening stock")
    assert row(biz, cam)["low"] is False
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "2")], post=True)), 201)
    r = row(biz, cam)
    assert (r["quantity"], r["low"], r["negative"]) == ("4", True, False)
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "5")], post=True)), 201)                  # selling more than is in stock is allowed
    r = row(biz, cam, only="low")
    assert (r["quantity"], r["negative"]) == ("-1", True)
    assert ok(biz.get("/app/stock/summary"))["negative_count"] == 1


def test_opening_stock_and_adjustments_flow_into_the_pl_and_balance_sheet(biz):
    cam = mk_item(biz)
    op = adjust(biz, [{"item_id": cam["id"], "quantity": "10", "unit_cost": "300"}], kind="opening", reason="Opening stock")
    assert op["number"].startswith("PS/") and op["lines"][0]["value"] == "3000.00"
    bs = ok(biz.get("/app/reports/balance-sheet", params={"as_of": TOMORROW}))
    assets = {a["name"]: a["amount"] for a in bs["assets"]}
    equity = {e["name"]: e["amount"] for e in bs["equity"]}
    assert bs["balanced"] is True and assets["Closing stock"] == "3000.00" and equity["Opening stock brought in"] == "3000.00"
    assert bs["profit_and_loss"] == "0.00"                                                             # bringing stock in is not profit
    pl = ok(biz.get("/app/reports/profit-loss", params={"from": Y_AGO, "to": TOMORROW}))
    assert (pl["opening_stock"], pl["closing_stock"], pl["gross_profit"]) == ("3000.00", "3000.00", "0.00")
    dmg = adjust(biz, [{"item_id": cam["id"], "direction": "out", "quantity": "2"}], reason="Water damage")
    pl = ok(biz.get("/app/reports/profit-loss", params={"from": Y_AGO, "to": TOMORROW}))
    assert (pl["closing_stock"], pl["gross_profit"]) == ("2400.00", "-600.00")                         # the damaged stock is a loss
    bs = ok(biz.get("/app/reports/balance-sheet", params={"as_of": TOMORROW}))
    assert bs["balanced"] is True and bs["profit_and_loss"] == "-600.00"
    ok(biz.post(f"/app/stock/adjustments/{dmg['id']}/cancel", {"reason": "Found it was dry"}))
    assert row(biz, cam)["value"] == "3000.00"
    assert biz.post(f"/app/stock/adjustments/{dmg['id']}/cancel", {"reason": "Again please"}).status_code == 409
    lst = ok(biz.get("/app/stock/adjustments"))
    assert lst["total"] == 2 and {a["status"] for a in lst["items"]} == {"posted", "cancelled"}


def test_adjustment_validation(biz):
    cam, svc = mk_item(biz), mk_item(biz, "Installation", kind="service", hsn_sac="998734")
    e = adjust(biz, [{"item_id": cam["id"], "quantity": "1"}], kind="opening", code=422)
    assert "lines.0.unit_cost" in e["error"]["fields"]
    e = adjust(biz, [{"item_id": svc["id"], "quantity": "1"}], code=422)
    assert "service" in e["error"]["fields"]["lines.0.item_id"]
    e = adjust(biz, [{"item_id": cam["id"], "quantity": "1"}, {"item_id": cam["id"], "quantity": "2"}], code=422)
    assert "lines" in e["error"]["fields"]
    e = adjust(biz, [{"item_id": cam["id"], "direction": "out", "quantity": "1", "unit_cost": "5"}], code=422)
    assert "lines.0.unit_cost" in e["error"]["fields"]
    adjust(biz, [{"item_id": cam["id"], "quantity": "0"}], code=422)
    adjust(biz, [{"item_id": str(uuid.uuid4()), "quantity": "1"}], code=422)


def test_the_database_keeps_stock_rows_append_only_and_private(biz):
    s, c, cam = mk_supplier(biz), mk_customer(biz), mk_item(biz)
    svc = mk_item(biz, "Installation", kind="service", hsn_sac="998734")
    bill(biz, s, [{"item_id": cam["id"], "quantity": "5", "rate": "400"}], "B1")
    adj = adjust(biz, [{"item_id": cam["id"], "direction": "out", "quantity": "1"}])
    draft = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "1")])), 201)
    t = tenant_id_of(biz)

    def refused(sql, params=None):
        with pytest.raises(Exception) as e:
            db_exec(sql, params, platform=False, tenant_id=t)
        return str(e.value).lower()

    assert "permission denied" in refused("UPDATE stock_movements SET qty_in = qty_in + 1")
    assert "permission denied" in refused("DELETE FROM stock_movements")
    assert "permission denied" in refused("DELETE FROM stock_adjustments")
    assert "only be cancelled" in refused("UPDATE stock_adjustments SET reason = 'edited'")
    ins = ("INSERT INTO stock_movements (tenant_id, company_id, item_id, movement_date, source, invoice_id, qty_in) "
           "SELECT i.tenant_id, i.company_id, :item, current_date, 'sale', i.id, 1 FROM invoices i WHERE i.id = :inv")
    assert "posted document" in refused(ins, {"item": cam["id"], "inv": draft["id"]})
    assert "product" in refused(ins, {"item": svc["id"], "inv": draft["id"]})
    assert db_exec("SELECT count(*) FROM stock_movements", platform=False, tenant_id=t)[0][0] == 2
    assert db_exec("SELECT count(*) FROM stock_movements", platform=False, tenant_id=str(uuid.uuid4()))[0][0] == 0   # another tenant
    assert db_exec("SELECT count(*) FROM stock_adjustments", platform=False, tenant_id=None)[0][0] == 0           # no context
    assert adj["status"] == "posted"


def test_stock_groups_nest_file_products_and_filter_the_summary(biz):
    s = mk_supplier(biz)
    elec = ok(biz.post("/app/stock/groups", {"name": "Electronics"}), 201)
    mob = ok(biz.post("/app/stock/groups", {"name": "Mobiles", "parent_id": elec["id"]}), 201)
    assert (mob["path"], mob["parent_id"], elec["parent_id"]) == ("Electronics › Mobiles", elec["id"], None)
    r = biz.post("/app/stock/groups", {"name": "electronics"})
    assert r.status_code == 422 and "name" in r.json()["error"]["fields"]                                # names are unique
    phone = mk_item(biz, "Phone X", stock_group_id=mob["id"])
    cam = mk_item(biz, "Camera Y", stock_group_id=elec["id"])
    loose = mk_item(biz, "Loose Item")
    svc = mk_item(biz, "Repair", kind="service", hsn_sac="998734", stock_group_id=elec["id"])
    assert svc["stock_group_id"] is None and loose["stock_group_id"] is None                            # services never get a group
    bill(biz, s, [{"item_id": i["id"], "quantity": "2", "rate": "100"} for i in (phone, cam, loose)], "B1")
    all_rows = ok(biz.get("/app/stock/summary"))
    assert next(x for x in all_rows["rows"] if x["item_id"] == phone["id"])["group"] == "Electronics › Mobiles"
    under = ok(biz.get("/app/stock/summary", params={"group_id": elec["id"]}))                          # includes sub-groups
    assert {x["item_id"] for x in under["rows"]} == {phone["id"], cam["id"]} and under["total_value"] == "400.00"
    assert under["group"]["name"] == "Electronics"
    only_mob = ok(biz.get("/app/stock/summary", params={"group_id": mob["id"]}))
    assert [x["item_id"] for x in only_mob["rows"]] == [phone["id"]]
    listed = ok(biz.get("/app/stock/groups"))
    assert {g["name"]: (g["item_count"], g["child_count"]) for g in listed["items"]} == {"Electronics": (1, 1), "Mobiles": (1, 0)}
    assert listed["ungrouped_count"] == 1
    # a group cannot move under itself or its own sub-group; one with products / sub-groups cannot be deleted
    r = biz.put(f"/app/stock/groups/{elec['id']}", {"name": "Electronics", "parent_id": mob["id"]})
    assert r.status_code == 422 and "parent_id" in r.json()["error"]["fields"]
    assert biz.delete(f"/app/stock/groups/{elec['id']}").status_code == 409
    # move the product out, rename + move the group to the top, then delete it
    ok(biz.put(f"/app/items/{phone['id']}", {**{k: phone[k] for k in ("name", "kind", "hsn_sac", "unit", "gst_rate", "sale_price", "purchase_price")},
                                             "stock_group_id": None}))
    moved = ok(biz.put(f"/app/stock/groups/{mob['id']}", {"name": "Phones", "parent_id": None}))
    assert (moved["path"], moved["parent_id"]) == ("Phones", None)
    assert biz.delete(f"/app/stock/groups/{mob['id']}").status_code == 204
    # a group id from nowhere is refused, and the Primary root is not a group you can edit
    r = biz.post("/app/items", {"name": "Ghost", "kind": "product", "unit": "Nos", "stock_group_id": str(uuid.uuid4())})
    assert r.status_code == 422 and "stock_group_id" in r.json()["error"]["fields"]
    t = tenant_id_of(biz)
    primary = db_exec("SELECT id FROM stock_groups WHERE is_system", platform=False, tenant_id=t)[0][0]
    assert biz.delete(f"/app/stock/groups/{primary}").status_code == 404
    # the database itself refuses a stock group on a service
    with pytest.raises(Exception):
        db_exec("UPDATE items SET stock_group_id = :g WHERE id = :i", {"g": elec["id"], "i": svc["id"]}, platform=False, tenant_id=t)
