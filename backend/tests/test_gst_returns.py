"""GSTR-1 / GSTR-3B prepared from the books (Tamil Nadu business, state 33, regular registration).

One month of documents, chosen so every table gets something and each figure can be worked out by hand:
  B2B   Sharma (registered, 33): 2 cameras + installation 500        -> 2500 taxable, CGST 225, SGST 225, value 2950
  B2CL  Bengaluru Retail (unregistered, 29): 100 cameras             -> 100000, IGST 18000, value 118000 (> 1 lakh)
  B2CS  Mysore Walk-in (unregistered, 29): 2 cameras                 -> 2000, IGST 360
  B2CS  Chennai Walk-in (unregistered, 33): 3 cameras + 1 kg rice 0% -> 3000, CGST 270, SGST 270; 200 nil / exempt
  cancelled B2B invoice, one draft
  credit notes: 1 camera to Sharma (CDNR), 10 to Bengaluru (CDNUR B2CL), 1 to Chennai (reduces B2CS)
"""
from tests.test_books_flow import TODAY, L, biz, mk_customer, mk_item, mk_supplier, ok, sale_body  # noqa: F401  (biz is a fixture)
from tests.test_books_notes import note_body

G1, G3 = "/app/reports/gstr-1", "/app/reports/gstr-3b"
MONTH = {"period": TODAY.strftime("%Y-%m"), "frequency": "monthly"}


def _post(api, body):
    return ok(api.post("/app/sales/invoices", {**body, "post": True}), 201)


def _cn(api, inv, lines):
    return ok(api.post("/app/sales/credit-notes", note_body(inv, lines, post=True)), 201)


def _month(biz):
    sharma = mk_customer(biz)
    blr = mk_customer(biz, "Bengaluru Retail", state="29", registered=False)
    mys = mk_customer(biz, "Mysore Walk-in", state="29", registered=False)
    chn = mk_customer(biz, "Chennai Walk-in", state="33", registered=False)
    cam = mk_item(biz)
    rice = mk_item(biz, "Rice", sale="200", gst="0", hsn_sac="1006", unit="Kg")
    install = {"description": "Installation", "hsn_sac": "998734", "quantity": "1", "rate": "500", "gst_rate": "18"}
    b2b = _post(biz, sale_body(sharma, [L(cam, "2"), install]))
    b2cl = _post(biz, sale_body(blr, [L(cam, "100")]))
    _post(biz, sale_body(mys, [L(cam, "2")]))
    small = _post(biz, sale_body(chn, [L(cam, "3"), L(rice, "1")]))
    gone = _post(biz, sale_body(sharma, [L(cam, "1")]))
    ok(biz.post(f"/app/sales/invoices/{gone['id']}/cancel", {"reason": "Raised twice by mistake"}))
    ok(biz.post("/app/sales/invoices", sale_body(sharma, [L(cam)])), 201)                       # a draft: never reported
    _cn(biz, b2b, [L(cam, "1")]); _cn(biz, b2cl, [L(cam, "10")]); _cn(biz, small, [L(cam, "1")])
    # purchases: a registered supplier's bill (ITC), a debit note on it, and an unregistered supplier's bill
    kw, cash = mk_supplier(biz), mk_supplier(biz, "Local Hardware", registered=False)
    bill = ok(biz.post("/app/purchases/bills", {"party_id": kw["id"], "invoice_date": TODAY.isoformat(), "reference_no": "KW/9", "post": True,
                                                "lines": [{"item_id": cam["id"], "quantity": "4"}]}), 201)             # 2000, CGST 180, SGST 180
    ok(biz.post("/app/purchases/debit-notes", {"party_id": kw["id"], "invoice_date": TODAY.isoformat(), "original_invoice_id": bill["id"],
                                               "note_reason": "sales_return", "lines": [{"item_id": cam["id"], "quantity": "1"}], "post": True}), 201)
    ok(biz.post("/app/purchases/bills", {"party_id": cash["id"], "invoice_date": TODAY.isoformat(), "reference_no": "LH-1", "post": True,
                                         "lines": [{"description": "Screws", "quantity": "1", "rate": "100"}]}), 201)
    return {"b2b": b2b, "b2cl": b2cl, "gone": gone, "sharma": sharma}


def test_gstr1_tables_and_file_follow_the_books(biz):
    m = _month(biz)
    r = ok(biz.get(G1, params=MONTH))
    assert r["applicable"] is True and r["period"]["fp"] == TODAY.strftime("%m%Y") and r["period"]["frequency"] == "monthly"
    gstin = r["registration"]["gstin"]
    f = r["file"]
    assert (f["gstin"], f["fp"], r["file_name"]) == (gstin, r["period"]["fp"], f"GSTR1_{gstin}_{r['period']['fp']}.json")

    # Table 4A: only the live B2B invoice, intra-State, one rate line (camera + installation are both 18%)
    assert f["b2b"] == [{"ctin": m["sharma"]["gstin"], "inv": [{
        "inum": m["b2b"]["number"], "idt": TODAY.strftime("%d-%m-%Y"), "val": 2950.0, "pos": "33", "rchrg": "N", "inv_typ": "R",
        "itms": [{"num": 1, "itm_det": {"rt": 18, "txval": 2500.0, "camt": 225.0, "samt": 225.0, "csamt": 0}}]}]}]
    # Table 5: inter-State to an unregistered buyer above 1 lakh
    assert f["b2cl"] == [{"pos": "29", "inv": [{"inum": m["b2cl"]["number"], "idt": TODAY.strftime("%d-%m-%Y"), "val": 118000.0,
                                                "itms": [{"num": 1, "itm_det": {"rt": 18, "txval": 100000.0, "iamt": 18000.0, "csamt": 0}}]}]}]
    # Table 7: small B2C by place of supply and rate; the Chennai credit note reduces it; 0% rice is not here
    assert f["b2cs"] == [
        {"sply_ty": "INTER", "pos": "29", "typ": "OE", "rt": 18, "txval": 2000.0, "iamt": 360.0, "csamt": 0},
        {"sply_ty": "INTRA", "pos": "33", "typ": "OE", "rt": 18, "txval": 2000.0, "camt": 180.0, "samt": 180.0, "csamt": 0},
    ]
    # Table 9B: the note to the registered buyer, and the one against the B2C large invoice
    nt = f["cdnr"][0]["nt"][0]
    assert f["cdnr"][0]["ctin"] == m["sharma"]["gstin"] and nt["ntty"] == "C" and nt["val"] == 1180.0 and nt["inv_typ"] == "R"
    assert nt["itms"][0]["itm_det"] == {"rt": 18, "txval": 1000.0, "camt": 90.0, "samt": 90.0, "csamt": 0}
    assert len(f["cdnur"]) == 1 and f["cdnur"][0]["typ"] == "B2CL" and f["cdnur"][0]["pos"] == "29"
    assert f["cdnur"][0]["itms"][0]["itm_det"] == {"rt": 18, "txval": 10000.0, "iamt": 1800.0, "csamt": 0}
    # Table 12: B2B and B2C parts; services report UQC NA and no quantity; credit notes reduce
    hb2b = {(h["hsn_sc"], h["uqc"]): h for h in f["hsn"]["hsn_b2b"]}
    assert hb2b[("85258090", "NOS")]["qty"] == 1.0 and hb2b[("85258090", "NOS")]["txval"] == 1000.0
    assert hb2b[("998734", "NA")]["qty"] == 0.0 and hb2b[("998734", "NA")]["txval"] == 500.0
    hb2c = {(h["hsn_sc"], h["rt"]): h for h in f["hsn"]["hsn_b2c"]}
    cam = hb2c[("85258090", 18)]
    assert (cam["qty"], cam["txval"], cam["iamt"], cam["camt"], cam["samt"]) == (94.0, 94000.0, 16560.0, 180.0, 180.0)
    assert hb2c[("1006", 0)]["uqc"] == "KGS" and hb2c[("1006", 0)]["txval"] == 200.0
    # Table 13: five invoice numbers issued (one cancelled; the draft has no number), three credit notes
    inv_docs, cn_docs = f["doc_issue"]["doc_det"]
    assert inv_docs["doc_num"] == 1 and inv_docs["docs"] == [{"num": 1, "from": m["b2b"]["number"], "to": m["gone"]["number"], "totnum": 5,
                                                              "cancel": 1, "net_issue": 4}]
    assert cn_docs["doc_num"] == 5 and cn_docs["docs"][0]["totnum"] == 3
    # on-screen: the summary, Table 8 totals left out of the file, and what to look at
    s = {x["key"]: x for x in r["summary"]}
    assert (s["b2b"]["count"], s["b2b"]["taxable"], s["b2cs"]["taxable"], s["cdnur"]["igst"]) == (1, "2500.00", "4000.00", "1800.00")
    assert r["nil"] == [{"supply_type": "INTRAB2C", "label": "Intra-State supplies to unregistered persons", "amount": "200.00"}]
    assert "nil" not in f
    levels = [i["level"] for i in r["issues"]]
    assert "error" not in levels and any("draft" in i["message"] for i in r["issues"])


def test_gstr3b_boxes_from_the_books(biz):
    _month(biz)
    r = ok(biz.get(G3, params=MONTH))
    a = {x["box"]: x for x in r["outward"]}
    # 3.1(a): 107500 issued - 12000 credited; IGST 18000 + 360 - 1800; CGST/SGST 225 + 270 - 90 - 90
    assert (a["3.1(a)"]["taxable"], a["3.1(a)"]["igst"], a["3.1(a)"]["cgst"], a["3.1(a)"]["sgst"]) == ("95500.00", "16560.00", "315.00", "315.00")
    assert a["3.1(c)"]["taxable"] == "200.00" and a["3.1(b)"]["tracked"] is False and a["3.1(d)"]["tracked"] is False
    assert r["inter_state"]["unregistered"] == [{"place_of_supply": "29-Karnataka", "taxable": "92000.00", "igst": "16560.00"}]
    itc = {x["label"]: x for x in r["itc"]}
    net = next(x for x in r["itc"] if x["box"] == "4C")
    assert itc["All other ITC: tax on purchase bills"]["cgst"] == "180.00" and (net["cgst"], net["sgst"], net["igst"]) == ("135.00", "135.00", "0.00")
    assert r["totals"]["tax"]["igst"] == "16560.00" and r["totals"]["itc"]["cgst"] == "135.00"
    assert any("unregistered suppliers" in i["message"] for i in r["issues"])


def test_periods_and_registrations_are_checked(biz):
    q = ok(biz.get(G1, params={"frequency": "quarterly"}))      # default: the last finished quarter
    assert q["period"]["frequency"] == "quarterly" and q["period"]["month"][-2:] in ("03", "06", "09", "12")
    assert q["period"]["from"][5:7] in ("01", "04", "07", "10")
    assert biz.get(G1, params={"period": "2026-05", "frequency": "quarterly"}).status_code == 422
    assert biz.get(G1, params={"period": "2099-01"}).status_code == 422
    assert biz.get(G1, params={"period": "2017-01"}).status_code == 422
    assert biz.get(G3, params={"period": "nope"}).status_code == 422
    assert biz.get(G1, params={**MONTH, "registration_id": "00000000-0000-0000-0000-000000000000"}).status_code == 422
    empty = ok(biz.get(G1, params=MONTH))                       # nothing posted yet: a nil return
    assert set(empty["file"]) == {"gstin", "fp", "version", "hash"} and any("nil GSTR-1" in i["message"] for i in empty["issues"])
