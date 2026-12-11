"""Invoice line and document tax computation. Pure functions, no I/O.

SCOPE (be honest about it): this computes GST on domestic B2B / B2C supplies using the rate the user selected per
item. It does NOT implement reverse charge, exports / SEZ supplies, cess, TCS/TDS, composition-levy computation or a
date-effective rate master (those are Phase 5). Whether the chosen rate and HSN are *correct* is the user's
responsibility; nothing here consults a government source.

Rules implemented
* Place of supply: sales -> the buyer's state (the company's own state for unregistered counter sales); purchases ->
  the company's state (the recipient). Intra-state iff supplier state == place of supply.
* Intra-state: CGST + SGST (each at half the rate, each rounded to paise on the line's taxable value), or CGST + UTGST
  when the place of supply is a union territory without a legislature. Inter-state: IGST.
* A supplier that cannot charge GST (unregistered or composition) issues a Bill of Supply: all tax is zero.
* Line:  gross = qty x rate; discount is a percentage OR an amount (never both); taxable = gross - discount.
  When the entered price includes tax, taxable = amount x 100 / (100 + rate). Taxes are always derived from the
  taxable value, never the other way round, so a line's tax is reproducible from its stored fields.
* Document: taxes are the SUM of the line taxes (so HSN-wise summaries always reconcile to the document). The grand
  total is rounded to the nearest rupee; the difference is posted to the Round Off ledger.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal

from app.domain.gst import UTGST_STATES
from app.domain.money import ZERO, q2, round_rupee

HUNDRED = Decimal("100")
MAX_RATE = Decimal("100")
MAX_QTY = Decimal("999999999.9999")
MAX_AMOUNT = Decimal("9999999999999.99")  # fits numeric(18,2) with headroom for sums


class TaxError(ValueError):
    """Raised with a message that is safe to show the user; `field` names the offending input."""

    def __init__(self, message: str, field: str = "_") -> None:
        super().__init__(message)
        self.field = field


@dataclass(frozen=True)
class LineInput:
    quantity: Decimal
    rate: Decimal                         # unit price (tax-exclusive unless price_includes_tax)
    gst_rate: Decimal = ZERO              # percent, e.g. Decimal("18")
    discount_percent: Decimal = ZERO
    discount_amount: Decimal = ZERO
    price_includes_tax: bool = False


@dataclass(frozen=True)
class LineResult:
    gross: Decimal
    discount: Decimal
    taxable: Decimal
    gst_rate: Decimal
    cgst: Decimal
    sgst: Decimal
    utgst: Decimal
    igst: Decimal

    @property
    def tax(self) -> Decimal:
        return self.cgst + self.sgst + self.utgst + self.igst

    @property
    def total(self) -> Decimal:
        return self.taxable + self.tax


def regime(supplier_state: str | None, place_of_supply: str | None) -> str:
    """'intra' (CGST+SGST/UTGST) or 'inter' (IGST). Both states are required for a taxable supply."""
    if not supplier_state or not place_of_supply:
        raise TaxError("The supplier's state and the place of supply are both needed to work out GST.", "place_of_supply")
    return "intra" if supplier_state == place_of_supply else "inter"


def compute_line(line: LineInput, *, tax_regime: str, place_of_supply: str | None, charge_gst: bool = True) -> LineResult:
    """Compute one line. `charge_gst=False` produces a zero-tax line (bill of supply)."""
    if line.quantity <= 0:
        raise TaxError("Quantity must be greater than zero.", "quantity")
    if line.quantity > MAX_QTY:
        raise TaxError("Quantity is too large.", "quantity")
    if line.rate < 0:
        raise TaxError("Rate cannot be negative.", "rate")
    if not (ZERO <= line.gst_rate <= MAX_RATE):
        raise TaxError("GST rate must be between 0 and 100.", "gst_rate")
    if line.discount_percent < 0 or line.discount_percent > HUNDRED:
        raise TaxError("Discount percentage must be between 0 and 100.", "discount_percent")
    if line.discount_amount < 0:
        raise TaxError("Discount amount cannot be negative.", "discount_amount")
    if line.discount_percent and line.discount_amount:
        raise TaxError("Give a discount percentage or a discount amount, not both.", "discount_percent")

    gross = q2(line.quantity * line.rate)
    discount = q2(gross * line.discount_percent / HUNDRED) if line.discount_percent else q2(line.discount_amount)
    if discount > gross:
        raise TaxError("The discount cannot be more than the line amount.", "discount_amount")
    after_discount = gross - discount
    rate = line.gst_rate if charge_gst else ZERO
    taxable = q2(after_discount * HUNDRED / (HUNDRED + rate)) if (line.price_includes_tax and rate) else after_discount
    if taxable > MAX_AMOUNT:
        raise TaxError("This line amount is too large.", "rate")

    cgst = sgst = utgst = igst = ZERO
    if rate:
        if tax_regime == "inter":
            igst = q2(taxable * rate / HUNDRED)
        else:
            half = q2(taxable * rate / (HUNDRED * 2))
            cgst = half
            if place_of_supply in UTGST_STATES:
                utgst = half
            else:
                sgst = half
    return LineResult(gross=gross, discount=discount, taxable=taxable, gst_rate=rate, cgst=cgst, sgst=sgst, utgst=utgst, igst=igst)


@dataclass(frozen=True)
class DocumentTotals:
    taxable: Decimal
    discount: Decimal
    cgst: Decimal
    sgst: Decimal
    utgst: Decimal
    igst: Decimal
    exact_total: Decimal                  # taxable + taxes, before rounding to the rupee
    round_off: Decimal                    # signed: grand_total - exact_total
    grand_total: Decimal
    lines: list[LineResult] = field(default_factory=list)

    @property
    def tax(self) -> Decimal:
        return self.cgst + self.sgst + self.utgst + self.igst


def totals(lines: list[LineResult], *, round_to_rupee: bool = True) -> DocumentTotals:
    if not lines:
        raise TaxError("Add at least one line.", "lines")
    taxable = sum((l.taxable for l in lines), ZERO)
    discount = sum((l.discount for l in lines), ZERO)
    cgst = sum((l.cgst for l in lines), ZERO)
    sgst = sum((l.sgst for l in lines), ZERO)
    utgst = sum((l.utgst for l in lines), ZERO)
    igst = sum((l.igst for l in lines), ZERO)
    exact = taxable + cgst + sgst + utgst + igst
    grand = round_rupee(exact) if round_to_rupee else exact
    if grand > MAX_AMOUNT:
        raise TaxError("The document total is too large.", "lines")
    return DocumentTotals(taxable=taxable, discount=discount, cgst=cgst, sgst=sgst, utgst=utgst, igst=igst,
                          exact_total=exact, round_off=grand - exact, grand_total=grand, lines=list(lines))
