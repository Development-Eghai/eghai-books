"""Bulk import of products and services from a CSV file (with optional opening stock).

All or nothing: every row is checked first; if any row has a problem nothing is saved and the problems are listed by row.
With `dry_run` only the check runs. Each item is created through the same service as the Add Item form (same rules, same
audit entries); opening stock is posted as ordinary opening-stock adjustments (PS numbers), so it can be cancelled later.
"""
from __future__ import annotations

import csv
import io
import re
import uuid
from datetime import date
from decimal import Decimal, InvalidOperation

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError, ValidationFailed
from app.models.accounting import Unit
from app.models.books import Item
from app.models.tenancy import Company
from app.schemas.books import ItemIn, StockAdjustmentIn, StockGroupIn
from app.services import fiscal, masters, stock
from app.services.common import Actor, RequestMeta

MAX_ROWS = 2000
COLUMNS = ["name", "kind", "sku", "barcode", "hsn_sac", "unit", "gst_rate", "sale_price", "purchase_price", "price_includes_tax",
           "stock_group", "reorder_level", "opening_qty", "opening_rate", "description"]
ALIASES = {
    "item": "name", "item_name": "name", "product": "name", "product_name": "name", "type": "kind",
    "hsn": "hsn_sac", "sac": "hsn_sac", "hsn_code": "hsn_sac", "hsn/sac": "hsn_sac", "uom": "unit",
    "gst": "gst_rate", "gst_%": "gst_rate", "gst_percent": "gst_rate", "tax_rate": "gst_rate",
    "selling_price": "sale_price", "sales_price": "sale_price", "price": "sale_price", "cost_price": "purchase_price", "cost": "purchase_price",
    "includes_gst": "price_includes_tax", "inclusive_of_gst": "price_includes_tax", "group": "stock_group", "category": "stock_group",
    "ean": "barcode", "upc": "barcode", "bar_code": "barcode", "barcode_no": "barcode",
    "opening_stock": "opening_qty", "opening_quantity": "opening_qty", "opening_cost": "opening_rate",
}
SAMPLE = (
    "name,kind,sku,barcode,hsn_sac,unit,gst_rate,sale_price,purchase_price,price_includes_tax,stock_group,reorder_level,opening_qty,opening_rate,description\n"
    "CCTV Camera 2MP,product,CAM-2MP,8901234567893,85258090,Nos,18,1800,1200,no,Electronics > Cameras,5,20,1200,Dome camera\n"
    "DVR 8 Channel,product,DVR-8,,85219090,Nos,18,4500,3200,no,Electronics > Recorders,2,6,3200,\n"
    "Coaxial Cable 90m,product,CBL-90,,85444999,Box,18,1650,1100,no,Accessories,3,10,1100,\n"
    "Installation charges,service,,,998734,Nos,18,500,0,no,,,,,Per camera\n"
)


def _key(h: str) -> str:
    k = (h or "").strip().lower().replace(" ", "_")
    return ALIASES.get(k, k)


def _num(v: str) -> str:
    return v.replace(",", "").replace("₹", "").replace("%", "").strip()


def _bool(v: str) -> bool | None:
    v = v.strip().lower()
    if v in ("", "no", "n", "false", "0"):
        return False if v else None
    if v in ("yes", "y", "true", "1"):
        return True
    raise ValueError


def _decimal(v: str) -> Decimal | None:
    v = _num(v)
    if v == "":
        return None
    try:
        return Decimal(v)
    except InvalidOperation:
        raise ValueError from None


def import_items(db: Session, *, actor: Actor, company: Company, text: str, dry_run: bool, skip_existing: bool,
                 opening_date: date | None, can_post_stock: bool, meta: RequestMeta | None) -> dict:
    reader = csv.reader(io.StringIO(text.lstrip("﻿")))
    rows = [r for r in reader]
    if not rows:
        raise ValidationFailed(fields={"file": "The file is empty."})
    header = [_key(h) for h in rows[0]]
    if "name" not in header:
        raise ValidationFailed(fields={"file": "The first row must be the column names, including a 'name' column. Download the sample file to see the format."})
    unknown = [rows[0][i] for i, h in enumerate(header) if h and h not in COLUMNS]
    data = [r for r in rows[1:] if any(c.strip() for c in r)]
    if len(data) > MAX_ROWS:
        raise ValidationFailed(fields={"file": f"At most {MAX_ROWS} rows can be imported at once; this file has {len(data)}."})

    units = {s.lower(): s for s in db.execute(select(Unit.symbol).where(Unit.company_id == company.id)).scalars()}
    existing = {n.lower() for n in db.execute(select(Item.name).where(Item.company_id == company.id)).scalars()}
    existing_bc = set(db.execute(select(Item.barcode).where(Item.company_id == company.id, Item.barcode.isnot(None))).scalars())
    existing_sku = {s.lower() for s in db.execute(select(Item.sku).where(Item.company_id == company.id, Item.sku.isnot(None))).scalars()}
    groups = stock._groups(db, company)
    paths = {p.lower(): gid for gid, p in stock._paths(groups).items() if p}

    errors: list[dict] = []
    ready: list[tuple[int, ItemIn, str | None, Decimal | None, Decimal | None]] = []
    seen, seen_sku, seen_bc, skipped, new_groups = set(), set(), set(), [], set()
    for n, raw in enumerate(data, start=2):          # row 1 is the header
        rec = {header[i]: (raw[i] if i < len(raw) else "").strip() for i in range(len(header)) if header[i] in COLUMNS}
        problems: list[str] = []

        def bad(msg: str) -> None:
            problems.append(msg)

        name = rec.get("name", "")
        if name.lower() in existing:
            if skip_existing:
                skipped.append({"row": n, "name": name})
                continue
            bad("An item with this name already exists (tick 'skip items that already exist' to leave it out).")
        if name and name.lower() in seen:
            bad("This name appears twice in the file.")
        seen.add(name.lower())
        kind = (rec.get("kind") or "product").lower()
        kind = {"goods": "product", "products": "product", "services": "service"}.get(kind, kind)
        unit = rec.get("unit") or "Nos"
        if unit.lower() not in units:
            bad(f"Unit '{unit}' is not one of your units ({', '.join(sorted(units.values())[:8])}…).")
        sku = rec.get("sku") or None
        if sku and (sku.lower() in existing_sku or sku.lower() in seen_sku):
            bad(f"SKU '{sku}' is already used.")
        if sku:
            seen_sku.add(sku.lower())
        barcode = rec.get("barcode") or None
        if barcode and re.fullmatch(r"\d(\.\d+)?[eE]\+\d+", barcode):
            bad(f"Barcode '{barcode}' was turned into scientific notation by the spreadsheet. Format the barcode column as Text and type it again.")
        elif barcode and (barcode in existing_bc or barcode in seen_bc):
            bad(f"Barcode '{barcode}' is already used.")
        if barcode:
            seen_bc.add(barcode)
        fields: dict = {"name": name, "kind": kind, "sku": sku, "barcode": barcode, "hsn_sac": rec.get("hsn_sac") or None,
                        "unit": units.get(unit.lower(), unit), "description": rec.get("description") or None}
        for f in ("gst_rate", "sale_price", "purchase_price", "reorder_level"):
            try:
                v = _decimal(rec.get(f, ""))
                if v is not None:
                    fields[f] = v
            except ValueError:
                bad(f"{f.replace('_', ' ').capitalize()} '{rec.get(f)}' is not a number.")
        try:
            b = _bool(rec.get("price_includes_tax", ""))
            if b is not None:
                fields["price_includes_tax"] = b
        except ValueError:
            bad("Price includes tax must be yes or no.")
        item_in = None
        try:
            item_in = ItemIn(**fields)
        except ValidationError as e:
            for err in e.errors():
                where = ".".join(str(x) for x in err["loc"]).replace("_", " ")
                bad(f"{where.capitalize()}: {err['msg'].removeprefix('Value error, ')}")
        if item_in and item_in.kind == "service" and item_in.hsn_sac and not item_in.hsn_sac.startswith("99"):
            bad("Services use SAC codes, which start with 99.")
        group = rec.get("stock_group") or None
        if group and kind == "service":
            group = None
        if group:
            norm = " › ".join(p.strip() for p in group.replace("›", ">").split(">") if p.strip())
            if norm.lower() not in paths:
                new_groups.add(norm)
            group = norm
        oq = orate = None
        try:
            oq = _decimal(rec.get("opening_qty", ""))
            orate = _decimal(rec.get("opening_rate", ""))
        except ValueError:
            bad("Opening quantity and opening rate must be numbers.")
        if oq is not None and oq != 0:
            if kind == "service":
                bad("Services have no stock; leave opening quantity empty.")
            elif oq < 0:
                bad("Opening quantity cannot be negative.")
            elif not can_post_stock:
                bad("Your role cannot enter opening stock; leave opening quantity empty or ask an owner.")
            if orate is None and item_in is not None:
                orate = item_in.purchase_price
            if orate is not None and orate < 0:
                bad("Opening rate cannot be negative.")
        else:
            oq = None
        if problems:
            errors.append({"row": n, "name": name or None, "problems": problems})
        elif item_in is not None:
            ready.append((n, item_in, group, oq, orate))

    with_stock = [r for r in ready if r[3]]
    if with_stock:
        if opening_date is None:
            raise ValidationFailed(fields={"opening_date": "Choose the date of the opening stock."})
        fiscal.financial_year_for_date(db, company, opening_date, field="opening_date")   # refuses a missing / closed year
    summary = {"rows": len(data), "ready": len(ready), "skipped": skipped, "errors": errors, "new_groups": sorted(new_groups),
               "with_opening_stock": len(with_stock), "unknown_columns": unknown,
               "opening_value": str(sum(((q * r) for _, _, _, q, r in with_stock), Decimal("0")).quantize(Decimal("0.01")))}
    if dry_run or errors or not ready:
        return {**summary, "imported": 0}

    # create the missing stock groups (parents first), then the items, then the opening stock
    for path in sorted(new_groups, key=lambda p: p.count("›")):
        parent_id = None
        parts = path.split(" › ")
        for i in range(len(parts)):
            sub = " › ".join(parts[:i + 1])
            if sub.lower() not in paths:
                g = stock.create_group(db, actor=actor, company=company, data=StockGroupIn(name=parts[i], parent_id=parent_id), meta=meta)
                paths[sub.lower()] = uuid.UUID(g["id"])
            parent_id = paths[sub.lower()]
    lines: list[dict] = []
    for n, item_in, group, oq, orate in ready:
        if group:
            item_in = item_in.model_copy(update={"stock_group_id": paths[group.lower()]})
        try:
            created = masters.create_item(db, actor=actor, company=company, data=item_in, meta=meta)
        except AppError as e:
            raise ValidationFailed(fields={"file": f"Row {n}: {e.message if hasattr(e, 'message') else e}"}) from e
        if oq:
            lines.append({"item_id": created["id"], "direction": "in", "quantity": oq, "unit_cost": orate})
    for i in range(0, len(lines), 200):
        stock.create_adjustment(db, actor=actor, company=company, meta=meta, data=StockAdjustmentIn(
            adjustment_date=opening_date, kind="opening", reason="Opening stock (imported from CSV)", lines=lines[i:i + 200]))
    return {**summary, "imported": len(ready)}
