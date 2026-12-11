"""GSTR-1 and GSTR-3B, prepared from the books. Nothing here is filed with the GST portal.

GSTR-1: every table eGhai Books can fill reliably (4A B2B, 5 B2C large, 7 B2C others, 9B credit notes, 12 HSN, 13 documents)
is built from POSTED sales invoices and credit notes of one GSTIN, and also written as a JSON file in the format the GST
Returns Offline Tool uses, for "Prepare offline > Upload" on the portal. Things the books do not record precisely enough are
left out of the file and listed instead (nil-rated / exempt / non-GST split for Table 8, exports, reverse charge, cess,
advances, e-commerce, amendments).

GSTR-3B: the figures for boxes 3.1, 3.2, 4 and 5, to compare with the portal's auto-filled values. No file: 3B is filled in
on the portal. Set-off (6.1), interest and late fee are worked out by the portal, not here.

All amounts are Decimal; the JSON file writes them as numbers rounded to paise (that is the portal's format).
"""
from __future__ import annotations

import re
import uuid
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ValidationFailed
from app.domain import gst
from app.domain.money import ZERO, money_str
from app.models.accounting import Unit
from app.models.books import Invoice, InvoiceLine
from app.models.tenancy import Company, GstRegistration
from app.services.common import today_for

FILE_VERSION = "GST3.2.2"                       # the Offline Tool's JSON format version this file follows
B2CL_LIMIT = Decimal("100000")                  # inter-state B2C invoices above this go to Table 5 (from 1 Aug 2024)
B2CL_LIMIT_OLD = Decimal("250000")              # ...and above this before then
B2CL_CHANGE = date(2024, 8, 1)
HSN_SPLIT_FROM = date(2025, 1, 1)               # Table 12 is reported in separate B2B and B2C parts from this period on
INV_NO_RE = re.compile(r"^[A-Za-z0-9/-]{1,16}$")  # what the portal accepts as an invoice / note number
NIL_TYPES = [("INTRB2B", "Inter-State supplies to registered persons"), ("INTRAB2B", "Intra-State supplies to registered persons"),
             ("INTRB2C", "Inter-State supplies to unregistered persons"), ("INTRAB2C", "Intra-State supplies to unregistered persons")]
DOC_TYPES = {1: "Invoices for outward supply", 5: "Credit Note"}
CENT = Decimal("0.01")


# ----------------------------------------------------------------------------------------------- small helpers
class Amt:
    """Taxable value and the three tax heads (State / UT tax together, as the returns show them)."""
    __slots__ = ("txval", "iamt", "camt", "samt")

    def __init__(self) -> None:
        self.txval = self.iamt = self.camt = self.samt = ZERO

    def add_line(self, ln: InvoiceLine, sign: int = 1) -> None:
        self.txval += sign * ln.taxable_value
        self.iamt += sign * ln.igst_amount
        self.camt += sign * ln.cgst_amount
        self.samt += sign * (ln.sgst_amount + ln.utgst_amount)

    def add(self, o: "Amt", sign: int = 1) -> None:
        self.txval += sign * o.txval; self.iamt += sign * o.iamt; self.camt += sign * o.camt; self.samt += sign * o.samt

    @property
    def tax(self) -> Decimal:
        return self.iamt + self.camt + self.samt

    def out(self) -> dict:
        return {"taxable": money_str(self.txval), "igst": money_str(self.iamt), "cgst": money_str(self.camt), "sgst": money_str(self.samt),
                "cess": "0.00"}


def _n(x: Decimal) -> float:
    return float(x.quantize(CENT))


def _rate(r: Decimal) -> int | float:
    r = r.normalize()
    return int(r) if r == r.to_integral_value() else float(r)


def _rate_str(r: Decimal) -> str:
    return format(r.normalize(), "f")


def _dmy(d: date) -> str:
    return d.strftime("%d-%m-%Y")


def _state(code: str | None) -> str:
    return f"{code}-{gst.STATES[code][0]}" if code in gst.STATES else (code or "")


def _gstin(doc: Invoice) -> str | None:
    return (doc.party_snapshot or {}).get("gstin") or None


def _inter(doc: Invoice) -> bool:
    if doc.tax_regime in ("intra", "inter"):
        return doc.tax_regime == "inter"
    return bool(doc.seller_state_code and doc.place_of_supply and doc.seller_state_code != doc.place_of_supply)


def _b2cl_limit(d: date) -> Decimal:
    return B2CL_LIMIT if d >= B2CL_CHANGE else B2CL_LIMIT_OLD


def _is_b2cl(doc: Invoice) -> bool:
    return not _gstin(doc) and _inter(doc) and doc.grand_total > _b2cl_limit(doc.invoice_date)


def _taxable_line(doc: Invoice, ln: InvoiceLine) -> bool:
    """A line that carries GST. 0% lines and bills of supply are nil-rated / exempt / non-GST (the books can't say which)."""
    return doc.document_type == "tax_invoice" and ln.gst_rate > 0


# ----------------------------------------------------------------------------------------------- period & registration
def _period(db: Session, company: Company, period: str | None, frequency: str) -> tuple[date, date, str, str]:
    today = today_for(company)
    if period is None:   # the last finished month (or quarter)
        last = today.replace(day=1) - timedelta(days=1)
        if frequency == "quarterly":
            while last.month not in (3, 6, 9, 12):
                last = last.replace(day=1) - timedelta(days=1)
        y, m = last.year, last.month
    else:
        mt = re.fullmatch(r"(\d{4})-(\d{2})", period)
        if not mt or not 1 <= int(mt[2]) <= 12 or not 2017 <= int(mt[1]) <= 2100:
            raise ValidationFailed(fields={"period": "Choose a month."})
        y, m = int(mt[1]), int(mt[2])
    if frequency == "quarterly" and m not in (3, 6, 9, 12):
        raise ValidationFailed(fields={"period": "For a quarterly return choose the quarter's last month (June, September, December or March)."})
    start = date(y, m - 2, 1) if frequency == "quarterly" else date(y, m, 1)
    end = (date(y + (m == 12), m % 12 + 1, 1)) - timedelta(days=1)
    if start > today:
        raise ValidationFailed(fields={"period": "That period hasn't started yet."})
    if start < date(2017, 7, 1):
        raise ValidationFailed(fields={"period": "GST returns start from July 2017."})
    label = start.strftime("%B %Y") if frequency == "monthly" else f"{start.strftime('%b')}–{end.strftime('%b %Y')}"
    return start, end, f"{m:02d}{y}", label


def _registrations(db: Session, company: Company) -> list[GstRegistration]:
    return list(db.execute(select(GstRegistration).where(GstRegistration.company_id == company.id, GstRegistration.status == "active",
                                                         GstRegistration.gstin.is_not(None))
                           .order_by(GstRegistration.is_default.desc(), GstRegistration.created_at)).scalars())


def _reg_dict(r: GstRegistration) -> dict:
    return {"id": str(r.id), "gstin": r.gstin, "state_code": r.state_code, "state_name": gst.STATES.get(r.state_code, ("",))[0] or None,
            "registration_type": r.registration_type, "registration_type_label": gst.REGISTRATION_TYPES.get(r.registration_type),
            "filing_frequency": r.filing_frequency, "legal_name": r.legal_name, "trade_name": r.trade_name}


def _setup(db: Session, company: Company, registration_id: uuid.UUID | None, period: str | None, frequency: str | None) -> dict:
    regs = _registrations(db, company)
    if not regs:
        raise ValidationFailed(fields={"registration_id": "Add your GSTIN under Settings > GST Configuration first."})
    reg = next((r for r in regs if r.id == registration_id), None) if registration_id else regs[0]
    if reg is None:
        raise ValidationFailed(fields={"registration_id": "Choose one of your active GST registrations."})
    if frequency is None:
        frequency = "quarterly" if reg.filing_frequency == "quarterly_qrmp" else "monthly"
    if frequency not in ("monthly", "quarterly"):
        raise ValidationFailed(fields={"frequency": "Choose monthly or quarterly."})
    start, end, fp, label = _period(db, company, period, frequency)
    head = {"registration": _reg_dict(reg), "registrations": [_reg_dict(r) for r in regs],
            "period": {"from": start.isoformat(), "to": end.isoformat(), "month": f"{end.year}-{end.month:02d}", "fp": fp, "label": label,
                       "frequency": frequency}}
    if reg.registration_type != "regular":
        head["applicable"] = False
        head["reason"] = ("Composition taxpayers don't file GSTR-1 or GSTR-3B; they file CMP-08 every quarter and GSTR-4 every year."
                          if reg.registration_type == "composition" else
                          f"eGhai Books prepares returns for Regular registrations only. This one is {gst.REGISTRATION_TYPES.get(reg.registration_type, reg.registration_type)}.")
    else:
        head["applicable"] = True
    return {"reg": reg, "start": start, "end": end, "fp": fp, "head": head}


def _docs(db: Session, company: Company, reg: GstRegistration, start: date, end: date, direction: str,
          statuses: tuple[str, ...] = ("posted",)) -> list[Invoice]:
    return list(db.execute(select(Invoice).where(
        Invoice.company_id == company.id, Invoice.gst_registration_id == reg.id, Invoice.direction == direction,
        Invoice.status.in_(statuses), Invoice.invoice_date >= start, Invoice.invoice_date <= end)
        .order_by(Invoice.invoice_date, Invoice.number)).scalars())


def _lines(db: Session, docs: list[Invoice]) -> dict[uuid.UUID, list[InvoiceLine]]:
    out: dict[uuid.UUID, list[InvoiceLine]] = defaultdict(list)
    ids = [d.id for d in docs]
    for i in range(0, len(ids), 1000):
        for ln in db.execute(select(InvoiceLine).where(InvoiceLine.invoice_id.in_(ids[i:i + 1000])).order_by(InvoiceLine.line_no)).scalars():
            out[ln.invoice_id].append(ln)
    return out


def _drafts(db: Session, company: Company, reg: GstRegistration, start: date, end: date, direction: str) -> int:
    return db.execute(select(func.count()).select_from(Invoice).where(
        Invoice.company_id == company.id, Invoice.direction == direction, Invoice.status == "draft",
        Invoice.invoice_date >= start, Invoice.invoice_date <= end,
        (Invoice.gst_registration_id == reg.id) | Invoice.gst_registration_id.is_(None))).scalar_one()


def _by_rate(doc: Invoice, lines: list[InvoiceLine]) -> dict[Decimal, Amt]:
    rates: dict[Decimal, Amt] = defaultdict(Amt)
    for ln in lines:
        if _taxable_line(doc, ln):
            rates[ln.gst_rate.normalize()].add_line(ln)
    return dict(sorted(rates.items()))


def _itms(rates: dict[Decimal, Amt], inter: bool, *, b2c_large: bool = False) -> list[dict]:
    out = []
    for i, (r, a) in enumerate(rates.items(), 1):
        det: dict = {"rt": _rate(r), "txval": _n(a.txval)}
        if inter or b2c_large:
            det["iamt"] = _n(a.iamt)
        else:
            det["camt"] = _n(a.camt); det["samt"] = _n(a.samt)
        det["csamt"] = 0
        out.append({"num": i, "itm_det": det})
    return out


def _sum(rates: dict[Decimal, Amt]) -> Amt:
    t = Amt()
    for a in rates.values():
        t.add(a)
    return t


def _doc_row(doc: Invoice, rates: dict[Decimal, Amt], **extra) -> dict:
    snap = doc.party_snapshot or {}
    return {"id": str(doc.id), "number": doc.number, "date": doc.invoice_date.isoformat(), "party": snap.get("name"), "gstin": _gstin(doc),
            "place_of_supply": _state(doc.place_of_supply), "value": money_str(doc.grand_total),
            "rates": [_rate_str(r) for r in rates], **_sum(rates).out(), **extra}


# ----------------------------------------------------------------------------------------------- GSTR-1
def gstr1(db: Session, company: Company, *, registration_id: uuid.UUID | None = None, period: str | None = None,
          frequency: str | None = None) -> dict:
    s = _setup(db, company, registration_id, period, frequency)
    head, reg, start, end, fp = s["head"], s["reg"], s["start"], s["end"], s["fp"]
    if not head["applicable"]:
        return head

    all_docs = _docs(db, company, reg, start, end, "sale", ("posted", "cancelled"))
    posted = [d for d in all_docs if d.status == "posted"]
    lines = _lines(db, posted)
    invoices = [d for d in posted if d.note_kind is None]
    notes = [d for d in posted if d.note_kind == "credit_note"]
    orig_ids = {d.original_invoice_id for d in notes} - {d.id for d in invoices}
    originals = {d.id: d for d in invoices}
    if orig_ids:
        originals.update({d.id: d for d in db.execute(select(Invoice).where(Invoice.id.in_(orig_ids))).scalars()})

    b2b: dict[str, list] = defaultdict(list); b2b_rows = []
    b2cl: dict[str, list] = defaultdict(list); b2cl_rows = []
    b2cs: dict[tuple[str, str, Decimal], Amt] = defaultdict(Amt)
    cdnr: dict[str, list] = defaultdict(list); cdnr_rows = []
    cdnur = []; cdnur_rows = []
    nil: dict[str, Decimal] = defaultdict(lambda: ZERO)
    hsn: dict[tuple[bool, str, str, Decimal], dict] = {}
    units = {u.symbol.lower(): u.uqc for u in db.execute(select(Unit).where(Unit.company_id == company.id)).scalars()}
    missing_hsn: list[str] = []
    bad_numbers: list[str] = []

    def add_hsn(doc: Invoice, ln: InvoiceLine, sign: int) -> None:
        code = (ln.hsn_sac or "").strip()
        if not code:
            if doc.number not in missing_hsn:
                missing_hsn.append(doc.number)
            return
        service = code.startswith("99")
        uqc = "NA" if service else (units.get((ln.unit or "").lower()) or "OTH")
        rate = ln.gst_rate.normalize() if doc.document_type == "tax_invoice" else ZERO
        key = (bool(_gstin(doc)), code, uqc, rate)
        row = hsn.setdefault(key, {"desc": ln.description[:30], "qty": ZERO, "amt": Amt()})
        if not service:
            row["qty"] += sign * ln.quantity
        row["amt"].add_line(ln, sign)

    def nil_key(doc: Invoice) -> str:
        return f"{'INTR' if _inter(doc) else 'INTRA'}{'B2B' if _gstin(doc) else 'B2C'}"

    for doc in invoices:
        if not INV_NO_RE.match(doc.number or ""):
            bad_numbers.append(doc.number)
        rates = _by_rate(doc, lines[doc.id])
        for ln in lines[doc.id]:
            add_hsn(doc, ln, 1)
            if not _taxable_line(doc, ln):
                nil[nil_key(doc)] += ln.taxable_value
        if not rates:
            continue
        inter = _inter(doc)
        if ctin := _gstin(doc):
            b2b[ctin].append({"inum": doc.number, "idt": _dmy(doc.invoice_date), "val": _n(doc.grand_total), "pos": doc.place_of_supply,
                              "rchrg": "N", "inv_typ": "R", "itms": _itms(rates, inter)})
            b2b_rows.append(_doc_row(doc, rates))
        elif _is_b2cl(doc):
            b2cl[doc.place_of_supply].append({"inum": doc.number, "idt": _dmy(doc.invoice_date), "val": _n(doc.grand_total),
                                              "itms": _itms(rates, True, b2c_large=True)})
            b2cl_rows.append(_doc_row(doc, rates))
        else:
            for r, a in rates.items():
                b2cs[("INTER" if inter else "INTRA", doc.place_of_supply, r)].add(a)

    for doc in notes:
        if not INV_NO_RE.match(doc.number or ""):
            bad_numbers.append(doc.number)
        rates = _by_rate(doc, lines[doc.id])
        for ln in lines[doc.id]:
            add_hsn(doc, ln, -1)
            if not _taxable_line(doc, ln):
                nil[nil_key(doc)] -= ln.taxable_value
        if not rates:
            continue
        inter = _inter(doc)
        orig = originals.get(doc.original_invoice_id)
        base = {"ntty": "C", "nt_num": doc.number, "nt_dt": _dmy(doc.invoice_date), "val": _n(doc.grand_total)}
        extra = {"original_number": orig.number if orig else None}
        if ctin := _gstin(doc):
            cdnr[ctin].append({**base, "pos": doc.place_of_supply, "rchrg": "N", "inv_typ": "R", "itms": _itms(rates, inter)})
            cdnr_rows.append(_doc_row(doc, rates, **extra))
        elif orig is not None and _is_b2cl(orig):
            cdnur.append({"typ": "B2CL", **base, "pos": doc.place_of_supply, "itms": _itms(rates, True, b2c_large=True)})
            cdnur_rows.append(_doc_row(doc, rates, **extra))
        else:   # notes on small B2C invoices reduce Table 7
            for r, a in rates.items():
                b2cs[("INTER" if inter else "INTRA", doc.place_of_supply, r)].add(a, -1)

    # ---- Table 7, Table 12, Table 13
    b2cs_rows = []
    b2cs_json = []
    for (sply, pos, r), a in sorted(b2cs.items(), key=lambda kv: (kv[0][1], kv[0][0], kv[0][2])):
        if a.txval == 0 and a.tax == 0:
            continue
        row: dict = {"sply_ty": sply, "pos": pos, "typ": "OE", "rt": _rate(r), "txval": _n(a.txval)}
        if sply == "INTER":
            row["iamt"] = _n(a.iamt)
        else:
            row["camt"] = _n(a.camt); row["samt"] = _n(a.samt)
        row["csamt"] = 0
        b2cs_json.append(row)
        b2cs_rows.append({"supply_type": "Inter-State" if sply == "INTER" else "Intra-State", "place_of_supply": _state(pos), "rate": _rate_str(r),
                          **a.out()})

    split = start >= HSN_SPLIT_FROM
    hsn_out: dict[str, list] = {"b2b": [], "b2c": []}
    hsn_json: dict[str, list] = {"b2b": [], "b2c": []}
    for (is_b2b, code, uqc, r), row in sorted(hsn.items(), key=lambda kv: (not kv[0][0], kv[0][1], kv[0][3])):
        part = "b2b" if (is_b2b or not split) else "b2c"
        a: Amt = row["amt"]
        qty = row["qty"].quantize(CENT)
        hsn_out[part].append({"hsn_sac": code, "description": row["desc"], "uqc": uqc, "quantity": format(qty.normalize(), "f"),
                              "rate": _rate_str(r), **a.out()})
        j: dict = {"num": len(hsn_json[part]) + 1, "hsn_sc": code, "desc": row["desc"], "uqc": uqc, "qty": float(qty), "rt": _rate(r),
                   "txval": _n(a.txval), "iamt": _n(a.iamt), "camt": _n(a.camt), "samt": _n(a.samt), "csamt": 0}
        if not split:
            j["val"] = _n(a.txval + a.tax)
        hsn_json[part].append(j)
    if not split:   # older periods: one HSN table; merge rows that only differed by B2B / B2C
        merged: dict[tuple, dict] = {}
        for j in hsn_json["b2b"]:
            k = (j["hsn_sc"], j["uqc"], j["rt"])
            if k in merged:
                m = merged[k]
                for f in ("qty", "txval", "iamt", "camt", "samt", "val"):
                    m[f] = round(m[f] + j[f], 2)
            else:
                merged[k] = dict(j)
        hsn_json["b2b"] = [{**j, "num": i} for i, j in enumerate(merged.values(), 1)]

    docs_out = []
    doc_det = []
    for doc_num, kinds in ((1, (None,)), (5, ("credit_note",))):
        series: dict[str, list[Invoice]] = defaultdict(list)
        for d in all_docs:
            if d.note_kind in kinds and d.number:
                series[re.sub(r"\d+$", "", d.number)].append(d)
        rows = []
        for prefix, ds in sorted(series.items()):
            def seq(d: Invoice) -> int:
                mt = re.search(r"(\d+)$", d.number)
                return int(mt[1]) if mt else 0
            ds.sort(key=seq)
            cancelled = sum(1 for d in ds if d.status == "cancelled")
            rows.append({"num": len(rows) + 1, "from": ds[0].number, "to": ds[-1].number, "totnum": len(ds), "cancel": cancelled,
                         "net_issue": len(ds) - cancelled})
        if rows:
            doc_det.append({"doc_num": doc_num, "doc_typ": DOC_TYPES[doc_num], "docs": rows})
            docs_out += [{"document_type": DOC_TYPES[doc_num], "from": r["from"], "to": r["to"], "total": r["totnum"],
                          "cancelled": r["cancel"], "net_issued": r["net_issue"]} for r in rows]

    # ---- the file
    file: dict = {"gstin": reg.gstin, "fp": fp, "version": FILE_VERSION, "hash": "hash"}
    if b2b:
        file["b2b"] = [{"ctin": c, "inv": v} for c, v in sorted(b2b.items())]
    if b2cl:
        file["b2cl"] = [{"pos": p, "inv": v} for p, v in sorted(b2cl.items())]
    if b2cs_json:
        file["b2cs"] = b2cs_json
    if cdnr:
        file["cdnr"] = [{"ctin": c, "nt": v} for c, v in sorted(cdnr.items())]
    if cdnur:
        file["cdnur"] = cdnur
    if split and (hsn_json["b2b"] or hsn_json["b2c"]):
        file["hsn"] = {k: v for k, v in (("hsn_b2b", hsn_json["b2b"]), ("hsn_b2c", hsn_json["b2c"])) if v}
    elif hsn_json["b2b"]:
        file["hsn"] = {"data": hsn_json["b2b"]}
    if doc_det:
        file["doc_issue"] = {"doc_det": doc_det}

    # ---- summary by table
    def total(rows: list[dict]) -> dict:
        t = {"taxable": ZERO, "igst": ZERO, "cgst": ZERO, "sgst": ZERO}
        for r in rows:
            for k in t:
                t[k] += Decimal(r[k])
        return {k: money_str(v) for k, v in t.items()} | {"cess": "0.00"}

    summary = [
        {"table": "4A", "key": "b2b", "label": "B2B invoices (to registered buyers)", "count": len(b2b_rows), **total(b2b_rows)},
        {"table": "5", "key": "b2cl", "label": f"B2C large (inter-State, invoice over ₹{'1' if end >= B2CL_CHANGE else '2.5'} lakh)", "count": len(b2cl_rows), **total(b2cl_rows)},
        {"table": "7", "key": "b2cs", "label": "B2C others (by place of supply and rate)", "count": len(b2cs_rows), **total(b2cs_rows)},
        {"table": "9B", "key": "cdnr", "label": "Credit notes to registered buyers", "count": len(cdnr_rows), **total(cdnr_rows)},
        {"table": "9B", "key": "cdnur", "label": "Credit notes to unregistered buyers (B2C large)", "count": len(cdnur_rows), **total(cdnur_rows)},
    ]
    nil_rows = [{"supply_type": k, "label": lbl, "amount": money_str(nil[k])} for k, lbl in NIL_TYPES if nil.get(k)]

    issues: list[dict] = []
    if missing_hsn:
        issues.append({"level": "error", "message": f"{len(missing_hsn)} document(s) have lines without an HSN / SAC code, so those lines are not in the "
                       f"HSN table (Table 12): {', '.join(missing_hsn[:5])}{' …' if len(missing_hsn) > 5 else ''}. Add them in the Offline Tool before "
                       "you upload, and set the code on the item for future invoices."})
    if bad_numbers:
        issues.append({"level": "error", "message": f"The portal accepts invoice and note numbers of up to 16 letters, digits, '/' or '-'. "
                       f"These don't fit: {', '.join(bad_numbers[:5])}{' …' if len(bad_numbers) > 5 else ''}. Shorten the prefix under Settings > Numbering for future documents."})
    if any(Decimal(r["taxable"]) < 0 for r in b2cs_rows):
        issues.append({"level": "warning", "message": "Some B2C others (Table 7) rows are negative because credit notes this period are larger than the sales "
                       "they reduce. The portal may not accept a negative row: adjust it against the original period if needed."})
    if nil_rows:
        issues.append({"level": "info", "message": "You have nil-rated, exempt or non-GST sales (0% lines or bills of supply). Your books don't record which of the "
                       "three each one is, so they are not in the file: enter the totals shown under Table 8 on the portal, in the right column."})
    drafts = _drafts(db, company, reg, start, end, "sale")
    if drafts:
        issues.append({"level": "info", "message": f"{drafts} draft sales document(s) dated in this period are not included. Post or delete them first."})
    if not posted:
        issues.append({"level": "info", "message": "No posted sales invoices or credit notes in this period. If that is right, file a nil GSTR-1 on the portal."})

    return {
        **head,
        "summary": summary,
        "b2b": b2b_rows, "b2cl": b2cl_rows, "b2cs": b2cs_rows, "cdnr": cdnr_rows, "cdnur": cdnur_rows,
        "hsn_b2b": hsn_out["b2b"], "hsn_b2c": hsn_out["b2c"], "hsn_split": split, "documents": docs_out, "nil": nil_rows,
        "issues": issues,
        "file": file, "file_name": f"GSTR1_{reg.gstin}_{fp}.json", "file_version": FILE_VERSION,
        "notes": [
            "Prepared from the posted sales invoices and credit notes of this GSTIN dated in the period. Nothing is filed: upload the file on the GST portal "
            "(Returns Dashboard > GSTR-1 > Prepare offline > Upload) or open it in the GST Returns Offline Tool, check every table, then file on the portal.",
            "The file follows the Offline Tool's JSON format. eGhai Books is not a GST Suvidha Provider; the portal's own checks decide what it accepts.",
            "Not in the file: nil-rated / exempt / non-GST supplies (Table 8, totals shown on this page), exports and SEZ supplies (Table 6), reverse charge, cess, "
            "advances (Table 11), e-commerce supplies (Tables 14 and 15) and amendments of earlier periods (Tables 9A, 10, 11). Add them on the portal if they apply.",
            "A credit note to an unregistered buyer is reported in Table 9B only when its invoice was B2C large; otherwise it reduces Table 7, as the portal expects.",
            "Table 13 counts the numbers issued in the period by series, including cancelled documents. A document cancelled after you filed is shown as cancelled.",
        ],
    }


# ----------------------------------------------------------------------------------------------- GSTR-3B
def gstr3b(db: Session, company: Company, *, registration_id: uuid.UUID | None = None, period: str | None = None,
           frequency: str | None = None) -> dict:
    s = _setup(db, company, registration_id, period, frequency)
    head, reg, start, end = s["head"], s["reg"], s["start"], s["end"]
    if not head["applicable"]:
        return head

    sales = _docs(db, company, reg, start, end, "sale")
    buys = _docs(db, company, reg, start, end, "purchase")
    lines = _lines(db, sales + buys)

    taxable, nil_out = Amt(), Amt()
    to_unreg: dict[str, Amt] = defaultdict(Amt)
    to_comp: dict[str, Amt] = defaultdict(Amt)
    for doc in sales:
        sign = -1 if doc.note_kind == "credit_note" else 1
        snap = doc.party_snapshot or {}
        for ln in lines[doc.id]:
            if _taxable_line(doc, ln):
                taxable.add_line(ln, sign)
                if _inter(doc) and not _gstin(doc):
                    to_unreg[doc.place_of_supply].add_line(ln, sign)
                elif _inter(doc) and snap.get("gst_treatment") == "composition":
                    to_comp[doc.place_of_supply].add_line(ln, sign)
            else:
                nil_out.add_line(ln, sign)

    itc_bills, itc_notes = Amt(), Amt()
    exempt_in = {"inter": ZERO, "intra": ZERO}
    unregistered_bills = 0
    for doc in buys:
        sign = -1 if doc.note_kind == "debit_note" else 1
        snap = doc.party_snapshot or {}
        treatment = snap.get("gst_treatment")
        counted = False
        for ln in lines[doc.id]:
            if _taxable_line(doc, ln):
                (itc_notes if sign < 0 else itc_bills).add_line(ln)
            elif doc.document_type == "tax_invoice" or treatment == "composition":
                exempt_in["inter" if _inter(doc) else "intra"] += sign * ln.taxable_value
            elif not counted:
                unregistered_bills += 1; counted = True
    itc = Amt(); itc.add(itc_bills); itc.add(itc_notes, -1)

    def row(box: str, label: str, a: Amt | None, *, igst_only: bool = False, note: str | None = None) -> dict:
        if a is None:
            return {"box": box, "label": label, "tracked": False, "note": note}
        out = a.out()
        if igst_only:
            out = {"taxable": out["taxable"], "igst": out["igst"]}
        return {"box": box, "label": label, "tracked": True, **out, **({"note": note} if note else {})}

    def by_state(d: dict[str, Amt]) -> list[dict]:
        return [{"place_of_supply": _state(p), "taxable": money_str(a.txval), "igst": money_str(a.iamt)}
                for p, a in sorted(d.items()) if a.txval or a.iamt]

    issues: list[dict] = []
    if nil_out.txval:
        issues.append({"level": "info", "message": "Box 3.1(c) includes all your 0% sales and bills of supply. If some of them are non-GST supplies, move that part "
                       "to 3.1(e) on the portal."})
    if unregistered_bills:
        issues.append({"level": "info", "message": f"{unregistered_bills} bill(s) from unregistered suppliers are not in any box. If any of them is liable to "
                       "reverse charge, add it in 3.1(d) and 4A(3) on the portal."})
    for direction, noun in (("sale", "sales"), ("purchase", "purchase")):
        n = _drafts(db, company, reg, start, end, direction)
        if n:
            issues.append({"level": "info", "message": f"{n} draft {noun} document(s) dated in this period are not included. Post or delete them first."})

    return {
        **head,
        "outward": [
            row("3.1(a)", "Outward taxable supplies (other than zero rated, nil rated and exempted)", taxable),
            row("3.1(b)", "Outward taxable supplies (zero rated)", None, note="Exports and SEZ supplies aren't recorded in eGhai Books."),
            row("3.1(c)", "Other outward supplies (nil rated, exempted)", nil_out),
            row("3.1(d)", "Inward supplies (liable to reverse charge)", None, note="Reverse charge isn't recorded in eGhai Books."),
            row("3.1(e)", "Non-GST outward supplies", None, note="Included in 3.1(c): your books don't separate them."),
        ],
        "inter_state": {"unregistered": by_state(to_unreg), "composition": by_state(to_comp)},
        "itc": [
            row("4A(1)–(4)", "Import of goods / services, inward supplies liable to reverse charge, inward supplies from ISD", None,
                note="Not recorded in eGhai Books."),
            row("4A(5)", "All other ITC: tax on purchase bills", itc_bills),
            row("4A(5)", "Less: tax on debit notes you issued to suppliers", itc_notes),
            row("4B", "ITC reversed", None, note="Blocked credits and other reversals aren't worked out: enter them on the portal."),
            row("4C", "Net ITC available (as per your books)", itc),
        ],
        "exempt_inward": [
            {"label": "From a supplier under composition scheme, exempt and nil rated supply", "inter": money_str(exempt_in["inter"]),
             "intra": money_str(exempt_in["intra"])},
        ],
        "totals": {"tax": {"igst": money_str(taxable.iamt), "cgst": money_str(taxable.camt), "sgst": money_str(taxable.samt), "cess": "0.00"},
                   "itc": {"igst": money_str(itc.iamt), "cgst": money_str(itc.camt), "sgst": money_str(itc.samt), "cess": "0.00"}},
        "issues": issues,
        "notes": [
            "These are the figures your books give for each box, to compare with what the portal fills in from GSTR-1 and GSTR-2B. GSTR-3B is "
            "filled in and filed on the portal; eGhai Books files nothing.",
            "Claim input tax only as far as it appears in your GSTR-2B. Purchase bills are counted by bill date, which may differ from when the supplier filed.",
            "Payment of tax (6.1), set-off between IGST, CGST and SGST, interest and late fee are worked out on the portal.",
        ],
    }
