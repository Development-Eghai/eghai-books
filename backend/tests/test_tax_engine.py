"""TEST M - GST and rounding maths (pure functions). Expected values are worked out by hand in the comments."""
import random
from decimal import Decimal as D

import pytest

from app.domain import tax
from app.domain.money import dec, money_str, q2, round_rupee


def line(**kw):
    base = dict(quantity=D("1"), rate=D("1000"), gst_rate=D("18"))
    base.update(kw)
    return tax.LineInput(**base)


def calc(l, regime="intra", pos="33", charge=True):
    return tax.compute_line(l, tax_regime=regime, place_of_supply=pos, charge_gst=charge)


def test_intra_state_splits_tax_into_cgst_and_sgst():
    r = calc(line())                                   # 1000 @ 18% -> 90 + 90
    assert (r.taxable, r.cgst, r.sgst, r.igst, r.utgst) == (D("1000.00"), D("90.00"), D("90.00"), D("0.00"), D("0.00"))
    assert r.total == D("1180.00")


def test_inter_state_charges_igst_only():
    r = calc(line(), regime="inter", pos="27")
    assert (r.cgst, r.sgst, r.igst) == (D("0.00"), D("0.00"), D("180.00")) and r.total == D("1180.00")


def test_union_territory_without_legislature_uses_utgst():
    r = calc(line(), pos="04")                         # Chandigarh
    assert (r.cgst, r.utgst, r.sgst) == (D("90.00"), D("90.00"), D("0.00"))


def test_delhi_has_a_legislature_so_it_uses_sgst():
    r = calc(line(), pos="07")
    assert (r.cgst, r.sgst, r.utgst) == (D("90.00"), D("90.00"), D("0.00"))


def test_each_half_rate_is_rounded_separately_on_the_taxable_value():
    # 0.50 @ 5%: each half is 0.50 x 2.5% = 0.0125 -> 0.01, so CGST 0.01 + SGST 0.01 = 0.02 (not 0.025 -> 0.03)
    r = calc(line(rate=D("0.50"), gst_rate=D("5")))
    assert (r.cgst, r.sgst, r.tax) == (D("0.01"), D("0.01"), D("0.02"))


def test_half_up_rounding_not_bankers():
    assert q2(D("0.125")) == D("0.13") and q2(D("0.135")) == D("0.14") and q2(D("2.675")) == D("2.68")
    assert round_rupee(D("100.50")) == D("101.00") and round_rupee(D("100.49")) == D("100.00")


def test_percentage_discount_reduces_the_taxable_value():
    r = calc(line(discount_percent=D("10")))           # 1000 - 100 = 900; tax 18% = 162 -> 81 + 81
    assert (r.discount, r.taxable, r.cgst, r.sgst) == (D("100.00"), D("900.00"), D("81.00"), D("81.00"))


def test_amount_discount_and_quantity():
    r = calc(line(quantity=D("3"), rate=D("333.33"), discount_amount=D("50")))   # 999.99 - 50 = 949.99
    assert (r.gross, r.discount, r.taxable) == (D("999.99"), D("50.00"), D("949.99"))
    assert r.cgst == q2(D("949.99") * D("9") / 100) == D("85.50")


def test_tax_inclusive_price_is_backed_out():
    r = calc(line(rate=D("1180"), price_includes_tax=True))     # 1180 x 100 / 118 = 1000
    assert r.taxable == D("1000.00") and r.cgst == D("90.00") and r.total == D("1180.00")


def test_tax_inclusive_with_awkward_amount_still_reconciles_to_taxable_plus_tax():
    r = calc(line(rate=D("999"), price_includes_tax=True))      # 999 x 100/118 = 846.6101... -> 846.61
    assert r.taxable == D("846.61")
    assert r.total == r.taxable + r.tax


def test_bill_of_supply_never_charges_tax_even_if_a_rate_is_set():
    r = calc(line(gst_rate=D("28")), regime="none", charge=False)
    assert (r.tax, r.gst_rate, r.total) == (D("0.00"), D("0"), D("1000.00"))


def test_zero_rate_is_zero_tax():
    assert calc(line(gst_rate=D("0"))).tax == D("0.00")


@pytest.mark.parametrize("kw,field", [
    (dict(quantity=D("0")), "quantity"), (dict(quantity=D("-1")), "quantity"), (dict(rate=D("-5")), "rate"),
    (dict(gst_rate=D("101")), "gst_rate"), (dict(gst_rate=D("-1")), "gst_rate"), (dict(discount_percent=D("101")), "discount_percent"),
    (dict(discount_amount=D("-1")), "discount_amount"), (dict(discount_percent=D("5"), discount_amount=D("5")), "discount_percent"),
    (dict(discount_amount=D("1000.01")), "discount_amount"), (dict(quantity=D("1000000000")), "quantity"),
])
def test_invalid_lines_are_rejected_with_the_field_name(kw, field):
    with pytest.raises(tax.TaxError) as e:
        calc(line(**kw))
    assert e.value.field == field


def test_regime_needs_both_states():
    assert tax.regime("33", "33") == "intra" and tax.regime("33", "27") == "inter"
    with pytest.raises(tax.TaxError):
        tax.regime(None, "27")


def test_document_total_rounds_to_the_rupee_and_reports_the_round_off():
    a = calc(line(rate=D("100.10")))                    # taxable 100.10, CGST = SGST = 9.01 -> exact 118.12
    doc = tax.totals([a])
    assert doc.exact_total == D("118.12") and doc.grand_total == D("118.00") and doc.round_off == D("-0.12")
    b = calc(line(rate=D("100.50"), gst_rate=D("0")))   # 100.50 -> rounds UP to 101.00
    assert tax.totals([b]).round_off == D("0.50") and tax.totals([b]).grand_total == D("101.00")


def test_document_tax_is_the_sum_of_line_taxes_so_hsn_summaries_reconcile():
    ls = [calc(line(rate=D("33.33"), quantity=D("3"))), calc(line(rate=D("12.35"), gst_rate=D("5"))), calc(line(rate=D("7.77"), gst_rate=D("12")))]
    doc = tax.totals(ls)
    assert doc.cgst == sum(l.cgst for l in ls) and doc.sgst == sum(l.sgst for l in ls)
    assert doc.exact_total == sum(l.total for l in ls)
    assert doc.exact_total + doc.round_off == doc.grand_total


def test_a_document_needs_lines():
    with pytest.raises(tax.TaxError):
        tax.totals([])


def test_property_every_stored_amount_has_two_places_and_adds_up():
    rnd = random.Random(7)
    for _ in range(500):
        l = line(quantity=D(rnd.randint(1, 9999)) / D(10 ** rnd.randint(0, 3)), rate=D(rnd.randint(0, 5_000_000)) / D(100),
                 gst_rate=rnd.choice([D("0"), D("0.25"), D("3"), D("5"), D("12"), D("18"), D("28"), D("40")]),
                 discount_percent=D(rnd.choice([0, 0, 5, 12.5])), price_includes_tax=rnd.random() < 0.3)
        r = calc(l, regime=rnd.choice(["intra", "inter"]), pos=rnd.choice(["33", "04", "27"]))
        for v in (r.gross, r.discount, r.taxable, r.cgst, r.sgst, r.utgst, r.igst):
            assert v == q2(v) and v >= 0
        assert r.total == r.taxable + r.tax
        assert r.taxable == r.gross - r.discount or l.price_includes_tax
        doc = tax.totals([r])
        assert doc.grand_total == round_rupee(doc.exact_total) and abs(doc.round_off) <= D("0.50")


def test_decimal_parsing_never_goes_through_float_artifacts():
    assert dec("0.1") + dec("0.2") == D("0.3")
    assert dec(1) == D(1) and dec(D("2.50")) == D("2.50")
    assert money_str(D("5")) == "5.00" and money_str(D("1234.5")) == "1234.50"
    for bad in (None, True, "abc", "NaN", "Infinity"):
        with pytest.raises(ValueError):
            dec(bad)
