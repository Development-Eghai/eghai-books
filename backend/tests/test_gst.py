"""GSTIN structure, state code and Mod-36 checksum. These checks are NOT verification against the GST portal."""
import pytest

from app.domain import gst
from tests.helpers import make_gstin


def test_known_published_sample_gstin_is_valid():
    # 27AAPFU0939F1ZV is the widely published sample GSTIN used in GST documentation (checksum character V).
    r = gst.validate_gstin("27AAPFU0939F1ZV")
    assert r.valid, r.errors
    assert (r.state_code, r.state_name, r.pan) == ("27", "Maharashtra", "AAPFU0939F")
    assert r.entity_type == "Firm / LLP"


def test_checksum_character_is_computed_not_assumed():
    assert gst.gstin_checksum_char("27AAPFU0939F1Z") == "V"


@pytest.mark.parametrize("state", ["01", "07", "19", "27", "29", "33", "36", "37", "38"])
def test_generated_gstins_validate_for_real_state_codes(state):
    assert gst.validate_gstin(make_gstin(state)).valid


def test_wrong_check_digit_is_rejected_with_helpful_message():
    good = make_gstin("33")
    bad = good[:-1] + ("A" if good[-1] != "A" else "B")
    r = gst.validate_gstin(bad)
    assert not r.valid and any("check digit" in e for e in r.errors)


@pytest.mark.parametrize("value,fragment", [
    ("", "15 characters"), ("27AAPFU0939F1Z", "15 characters"), ("27AAPFU0939F1ZVV", "15 characters"),
    ("2AAAPFU0939F1ZV", "format"), ("27aapfu0939f1zx", None),  # lower-case is normalised; checksum then fails
])
def test_structure_errors(value, fragment):
    r = gst.validate_gstin(value)
    assert not r.valid
    if fragment:
        assert fragment in r.errors[0]


def test_unknown_state_code_rejected():
    # state code 50 does not exist; build a structurally valid GSTIN with a correct checksum for it
    first14 = "50AAPFU0939F1Z"
    r = gst.validate_gstin(first14 + gst.gstin_checksum_char(first14))
    assert not r.valid and any("state code" in e for e in r.errors)


def test_historical_codes_25_and_28_not_accepted_for_new_registrations():
    for code in ("25", "28"):
        first14 = f"{code}AAPFU0939F1Z"
        assert not gst.validate_gstin(first14 + gst.gstin_checksum_char(first14)).valid


def test_whitespace_and_case_normalised():
    assert gst.validate_gstin(" 27 aapfu0939f1zv ").valid


def test_relaxed_types_do_not_apply_regular_layout():
    # TDS deductor identifiers differ from the regular layout; only a relaxed structural check applies
    r = gst.validate_registration_gstin("07ABCDE1234F1D1", "tds_deductor")
    assert r.valid and r.state_code == "07"
    assert not gst.validate_registration_gstin("07ABCDE1234F1D1", "regular").valid


def test_pan_validation():
    assert gst.validate_pan("abcde1234f") and not gst.validate_pan("ABCDE12345")


def test_result_always_labels_scope_as_format_and_checksum_only():
    assert gst.validate_gstin("27AAPFU0939F1ZV").as_dict()["scope"] == "format_and_checksum_only"


def test_utgst_states():
    assert "04" in gst.UTGST_STATES and "07" not in gst.UTGST_STATES and "34" not in gst.UTGST_STATES
