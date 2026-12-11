"""Request bodies for the books API. Money is `Decimal` with at most two places (four for unit rates / quantities);
anything more precise is rejected, never silently rounded."""
from __future__ import annotations

import re
import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.domain import gst

Money = Annotated[Decimal, Field(max_digits=18, decimal_places=2, ge=0, le=Decimal("9999999999999.99"))]
Rate4 = Annotated[Decimal, Field(max_digits=18, decimal_places=4, ge=0, le=Decimal("999999999999.9999"))]
Qty = Annotated[Decimal, Field(max_digits=18, decimal_places=4, gt=0, le=Decimal("999999999.9999"))]
Percent = Annotated[Decimal, Field(max_digits=7, decimal_places=3, ge=0, le=100)]

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_HSN = re.compile(r"^\d{4}(\d{2}(\d{2})?)?$")
_BARCODE = re.compile(r"^[\x21-\x7E]{1,64}$")  # printable ASCII, as barcode scanners type it


class Strict(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


def _blank_to_none(v):
    return None if isinstance(v, str) and not v.strip() else v


# ----------------------------------------------------------------------------------------------- parties
class PartyIn(Strict):
    kind: Literal["customer", "supplier"]
    name: Annotated[str, Field(min_length=2, max_length=200)]
    gst_treatment: Literal["registered", "unregistered", "composition", "consumer"] = "unregistered"
    gstin: str | None = None
    pan: str | None = None
    state_code: str | None = None
    address_line1: Annotated[str | None, Field(max_length=200)] = None
    address_line2: Annotated[str | None, Field(max_length=200)] = None
    city: Annotated[str | None, Field(max_length=100)] = None
    pin_code: Annotated[str | None, Field(max_length=10)] = None
    contact_person: Annotated[str | None, Field(max_length=120)] = None
    email: str | None = None
    phone: Annotated[str | None, Field(max_length=32)] = None
    credit_period_days: Annotated[int | None, Field(ge=0, le=3650)] = None
    credit_limit: Money | None = None
    notes: Annotated[str | None, Field(max_length=2000)] = None
    opening_balance: Money = Decimal("0.00")
    opening_type: Literal["Dr", "Cr"] | None = None

    _blank = field_validator("gstin", "pan", "state_code", "address_line1", "address_line2", "city", "pin_code", "contact_person",
                             "email", "phone", "notes", mode="before")(_blank_to_none)

    @field_validator("email")
    @classmethod
    def _email_ok(cls, v):
        if v and not _EMAIL.match(v):
            raise ValueError("Enter a valid email address.")
        return v.lower() if v else v


class PartyPatch(PartyIn):
    """Same shape; `kind` can be sent but cannot change (checked in the service)."""


# ----------------------------------------------------------------------------------------------- items
class ItemIn(Strict):
    name: Annotated[str, Field(min_length=2, max_length=200)]
    sku: Annotated[str | None, Field(max_length=60)] = None
    barcode: Annotated[str | None, Field(max_length=64)] = None
    kind: Literal["product", "service"] = "product"
    hsn_sac: str | None = None
    unit: Annotated[str, Field(min_length=1, max_length=12)] = "Nos"
    gst_rate: Percent = Decimal("0")
    sale_price: Rate4 = Decimal("0")
    purchase_price: Rate4 = Decimal("0")
    price_includes_tax: bool = False
    description: Annotated[str | None, Field(max_length=2000)] = None
    reorder_level: Rate4 | None = None
    stock_group_id: uuid.UUID | None = None

    _blank = field_validator("sku", "barcode", "hsn_sac", "description", "reorder_level", "stock_group_id", mode="before")(_blank_to_none)

    @field_validator("barcode")
    @classmethod
    def _barcode_ok(cls, v):
        if v is not None and not _BARCODE.match(v):
            raise ValueError("A barcode is 1–64 letters, digits or symbols, without spaces.")
        return v

    @field_validator("hsn_sac")
    @classmethod
    def _hsn_ok(cls, v):
        if v is not None and not _HSN.match(v):
            raise ValueError("HSN / SAC must be 4, 6 or 8 digits.")
        return v


# ----------------------------------------------------------------------------------------------- ledgers
class LedgerIn(Strict):
    name: Annotated[str, Field(min_length=2, max_length=200)]
    group_id: uuid.UUID
    opening_balance: Money = Decimal("0.00")
    opening_dr_cr: Literal["Dr", "Cr"] = "Dr"
    bank_name: Annotated[str | None, Field(max_length=120)] = None
    account_number: Annotated[str | None, Field(max_length=34)] = None
    ifsc: Annotated[str | None, Field(max_length=11)] = None
    branch: Annotated[str | None, Field(max_length=120)] = None
    is_active: bool = True

    _blank = field_validator("bank_name", "account_number", "ifsc", "branch", mode="before")(_blank_to_none)

    @field_validator("ifsc")
    @classmethod
    def _ifsc_ok(cls, v):
        if v is None:
            return v
        v = v.upper()
        if not re.fullmatch(r"[A-Z]{4}0[A-Z0-9]{6}", v):
            raise ValueError("An IFSC code has 4 letters, a zero, then 6 letters or digits.")
        return v


# ----------------------------------------------------------------------------------------------- invoices / bills
class InvoiceLineIn(Strict):
    item_id: uuid.UUID | None = None
    description: Annotated[str | None, Field(max_length=500)] = None
    hsn_sac: str | None = None
    quantity: Qty
    unit: Annotated[str | None, Field(max_length=12)] = None
    rate: Rate4 | None = None
    discount_percent: Percent = Decimal("0")
    discount_amount: Money = Decimal("0.00")
    gst_rate: Percent | None = None
    price_includes_tax: bool | None = None

    _blank = field_validator("description", "hsn_sac", "unit", mode="before")(_blank_to_none)

    @field_validator("hsn_sac")
    @classmethod
    def _hsn_ok(cls, v):
        if v is not None and not _HSN.match(v):
            raise ValueError("HSN / SAC must be 4, 6 or 8 digits.")
        return v

    @model_validator(mode="after")
    def _need_what(self):
        if self.item_id is None and not self.description:
            raise ValueError("Pick an item or type a description.")
        return self


class InvoiceIn(Strict):
    party_id: uuid.UUID
    invoice_date: date
    due_date: date | None = None
    reference_no: Annotated[str | None, Field(max_length=60)] = None
    place_of_supply: str | None = None
    gst_registration_id: uuid.UUID | None = None
    notes: Annotated[str | None, Field(max_length=2000)] = None
    terms: Annotated[str | None, Field(max_length=2000)] = None
    bill_total: Money | None = None  # purchase bills only: the total printed on the supplier's bill
    # credit / debit notes only: the document being corrected, and why
    original_invoice_id: uuid.UUID | None = None
    note_reason: Literal["sales_return", "post_sale_discount", "pricing_correction", "other"] | None = None
    lines: Annotated[list[InvoiceLineIn], Field(min_length=1, max_length=200)]
    post: bool = False

    _blank = field_validator("reference_no", "place_of_supply", "notes", "terms", mode="before")(_blank_to_none)

    @field_validator("place_of_supply")
    @classmethod
    def _pos_ok(cls, v):
        if v is not None and v not in gst.STATES:
            raise ValueError("Unknown state code.")
        return v

    @field_validator("due_date")
    @classmethod
    def _due_after_invoice(cls, v, info):
        inv = info.data.get("invoice_date")
        if v is not None and inv is not None and v < inv:
            raise ValueError("The due date cannot be before the invoice date.")
        return v


class ReasonIn(Strict):
    reason: Annotated[str, Field(min_length=5, max_length=300)]


# ----------------------------------------------------------------------------------------------- receipts / payments
class AllocationIn(Strict):
    invoice_id: uuid.UUID
    amount: Annotated[Decimal, Field(max_digits=18, decimal_places=2, gt=0)]


class SettlementIn(Strict):
    """A customer receipt or a supplier payment."""
    party_id: uuid.UUID
    voucher_date: date
    amount: Annotated[Decimal, Field(max_digits=18, decimal_places=2, gt=0, le=Decimal("9999999999999.99"))]
    account_ledger_id: uuid.UUID          # the cash or bank ledger
    mode: Literal["cash", "bank_transfer", "upi", "cheque", "card", "other"] = "cash"
    reference: Annotated[str | None, Field(max_length=60)] = None
    narration: Annotated[str | None, Field(max_length=500)] = None
    allocations: Annotated[list[AllocationIn], Field(max_length=200)] = []
    auto_allocate: bool = False           # apply to the oldest open documents first

    _blank = field_validator("reference", "narration", mode="before")(_blank_to_none)


# ----------------------------------------------------------------------------------------------- manual vouchers
class ManualLineIn(Strict):
    ledger_id: uuid.UUID
    debit: Money = Decimal("0.00")
    credit: Money = Decimal("0.00")
    narration: Annotated[str | None, Field(max_length=500)] = None

    _blank = field_validator("narration", mode="before")(_blank_to_none)


class JournalIn(Strict):
    type: Literal["journal", "contra"] = "journal"
    voucher_date: date
    narration: Annotated[str | None, Field(max_length=500)] = None
    reference: Annotated[str | None, Field(max_length=60)] = None
    lines: Annotated[list[ManualLineIn], Field(min_length=2, max_length=200)]

    _blank = field_validator("narration", "reference", mode="before")(_blank_to_none)


class ExpenseIn(Strict):
    voucher_date: date
    expense_ledger_id: uuid.UUID
    paid_from_ledger_id: uuid.UUID        # cash or bank ledger
    amount: Annotated[Decimal, Field(max_digits=18, decimal_places=2, gt=0, le=Decimal("9999999999999.99"))]
    narration: Annotated[str | None, Field(max_length=500)] = None
    reference: Annotated[str | None, Field(max_length=60)] = None

    _blank = field_validator("narration", "reference", mode="before")(_blank_to_none)


# ----------------------------------------------------------------------------------------------- groups / numbering / banking
class GroupIn(Strict):
    name: Annotated[str, Field(min_length=2, max_length=120)]
    parent_id: uuid.UUID


class StockGroupIn(Strict):
    name: Annotated[str, Field(min_length=2, max_length=120)]
    parent_id: uuid.UUID | None = None   # None = directly under Primary

    _blank = field_validator("parent_id", mode="before")(_blank_to_none)


class VoucherTypeIn(Strict):
    prefix: Annotated[str, Field(max_length=6, pattern=r"^[A-Za-z0-9-]*$")] = ""
    suffix: Annotated[str, Field(max_length=6, pattern=r"^[A-Za-z0-9-]*$")] = ""
    padding: Annotated[int, Field(ge=1, le=8)] = 4
    start_number: Annotated[int, Field(ge=1, le=99_999_999)] = 1
    reset_period: Literal["never", "yearly"] = "yearly"


class ClearItemIn(Strict):
    line_id: int
    cleared_on: date


class ClearIn(Strict):
    ledger_id: uuid.UUID
    items: Annotated[list[ClearItemIn], Field(min_length=1, max_length=500)]


class UnclearIn(Strict):
    ledger_id: uuid.UUID
    line_ids: Annotated[list[int], Field(min_length=1, max_length=500)]


# ----------------------------------------------------------------------------------------------- stock
class StockLineIn(Strict):
    item_id: uuid.UUID
    direction: Literal["in", "out"] = "in"
    quantity: Qty
    unit_cost: Rate4 | None = None

    _blank = field_validator("unit_cost", mode="before")(_blank_to_none)


class StockAdjustmentIn(Strict):
    adjustment_date: date
    kind: Literal["opening", "adjustment"] = "adjustment"
    reason: Annotated[str, Field(min_length=2, max_length=300)]
    lines: Annotated[list[StockLineIn], Field(min_length=1, max_length=200)]
