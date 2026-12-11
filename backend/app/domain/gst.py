"""GST reference data and GSTIN validation (pure functions, no I/O).

IMPORTANT: `validate_gstin` performs a FORMAT + STATE CODE + CHECKSUM check only. It does not verify that the GSTIN
is registered or active with the GST Network. Never describe it as "verified" in the UI or API.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

# GST state / UT codes -> (name, short code). 25 and 28 are historical codes (merged / pre-bifurcation) and are not
# accepted for new registrations; 26 and 37 replace them.
STATES: dict[str, tuple[str, str]] = {
    "01": ("Jammu & Kashmir", "JK"), "02": ("Himachal Pradesh", "HP"), "03": ("Punjab", "PB"),
    "04": ("Chandigarh", "CH"), "05": ("Uttarakhand", "UK"), "06": ("Haryana", "HR"), "07": ("Delhi", "DL"),
    "08": ("Rajasthan", "RJ"), "09": ("Uttar Pradesh", "UP"), "10": ("Bihar", "BR"), "11": ("Sikkim", "SK"),
    "12": ("Arunachal Pradesh", "AR"), "13": ("Nagaland", "NL"), "14": ("Manipur", "MN"), "15": ("Mizoram", "MZ"),
    "16": ("Tripura", "TR"), "17": ("Meghalaya", "ML"), "18": ("Assam", "AS"), "19": ("West Bengal", "WB"),
    "20": ("Jharkhand", "JH"), "21": ("Odisha", "OD"), "22": ("Chhattisgarh", "CG"), "23": ("Madhya Pradesh", "MP"),
    "24": ("Gujarat", "GJ"), "26": ("Dadra & Nagar Haveli and Daman & Diu", "DD"), "27": ("Maharashtra", "MH"),
    "29": ("Karnataka", "KA"), "30": ("Goa", "GA"), "31": ("Lakshadweep", "LD"), "32": ("Kerala", "KL"),
    "33": ("Tamil Nadu", "TN"), "34": ("Puducherry", "PY"), "35": ("Andaman & Nicobar Islands", "AN"),
    "36": ("Telangana", "TS"), "37": ("Andhra Pradesh", "AP"), "38": ("Ladakh", "LA"),
    "97": ("Other Territory", "OT"), "99": ("Centre Jurisdiction", "CJ"),
}
# UTGST (instead of SGST) applies to union territories WITHOUT a legislature. Delhi, Puducherry and
# Jammu & Kashmir have legislatures and use SGST. Used by the Phase 5 tax engine.
UTGST_STATES = {"04", "26", "31", "35", "38", "97"}

REGISTRATION_TYPES: dict[str, str] = {
    "regular": "Regular",
    "composition": "Composition",
    "unregistered": "Unregistered",
    "sez_unit": "SEZ Unit",
    "sez_developer": "SEZ Developer",
    "casual_taxable_person": "Casual Taxable Person",
    "non_resident_taxable_person": "Non-Resident Taxable Person",
    "input_service_distributor": "Input Service Distributor (ISD)",
    "tds_deductor": "TDS Deductor",
    "tcs_collector": "TCS Collector (e-commerce operator)",
    "uin_holder": "UIN Holder (embassy / UN body)",
}
FILING_FREQUENCIES = {"monthly": "Monthly", "quarterly_qrmp": "Quarterly (QRMP scheme)"}

CONSTITUTIONS = [
    "Proprietorship", "Partnership", "LLP", "Private Limited", "Public Limited", "HUF", "Trust", "Society", "Other",
]
INDUSTRIES = [
    "Retail", "Wholesale", "Distribution", "Manufacturing", "Trading", "IT Services", "Professional Services",
    "CCTV and Security Solutions", "Electronics", "Construction", "Healthcare", "Hospitality", "Other",
]

_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
_GSTIN_RE = re.compile(r"^(\d{2})([A-Z]{5}\d{4}[A-Z])([1-9A-Z])(Z)([0-9A-Z])$")
_PAN_RE = re.compile(r"^[A-Z]{5}\d{4}[A-Z]$")
_PAN_ENTITY = {  # 4th character of a PAN
    "P": "Individual", "C": "Company", "H": "HUF", "F": "Firm / LLP", "A": "Association of Persons",
    "T": "Trust", "B": "Body of Individuals", "L": "Local Authority", "J": "Artificial Juridical Person",
    "G": "Government",
}


def gstin_checksum_char(first14: str) -> str:
    """Mod-36 check character for the first 14 characters of a GSTIN."""
    total = 0
    for i, ch in enumerate(first14):
        value = _CHARS.index(ch)
        product = value * (1 if i % 2 == 0 else 2)
        total += product // 36 + product % 36
    return _CHARS[(36 - total % 36) % 36]


@dataclass(frozen=True)
class GstinResult:
    valid: bool
    gstin: str
    errors: list[str] = field(default_factory=list)
    state_code: str | None = None
    state_name: str | None = None
    pan: str | None = None
    entity_type: str | None = None

    def as_dict(self) -> dict:
        return {
            "valid": self.valid, "gstin": self.gstin, "errors": self.errors, "state_code": self.state_code,
            "state_name": self.state_name, "pan": self.pan, "entity_type": self.entity_type,
            "scope": "format_and_checksum_only",
        }


def normalize_gstin(value: str) -> str:
    return re.sub(r"\s+", "", value or "").upper()


def validate_gstin(value: str) -> GstinResult:
    gstin = normalize_gstin(value)
    if len(gstin) != 15:
        return GstinResult(False, gstin, ["A GSTIN has exactly 15 characters."])
    m = _GSTIN_RE.match(gstin)
    if not m:
        return GstinResult(
            False, gstin,
            ["Invalid GSTIN format. Expected: 2-digit state code, 10-character PAN, entity number, 'Z', check digit."],
        )
    state, pan, _entity_no, _z, check = m.groups()
    errors: list[str] = []
    if state not in STATES:
        errors.append(f"Unknown state code '{state}'.")
    if gstin_checksum_char(gstin[:14]) != check:
        errors.append("The check digit does not match. Please re-check the GSTIN for a typing error.")
    state_name = STATES[state][0] if state in STATES else None
    return GstinResult(
        not errors, gstin, errors, state, state_name, pan, _PAN_ENTITY.get(pan[3]),
    )


# TDS deductors, TCS collectors and UIN holders use identifiers that do not follow the regular GSTIN layout
# (different 13th/14th characters, or a 4-digit UIN prefix), so only a relaxed structure check applies to them.
RELAXED_TYPES = {"tds_deductor", "tcs_collector", "uin_holder"}


def validate_registration_gstin(value: str, registration_type: str) -> GstinResult:
    """GSTIN check appropriate for the registration category (format/state/checksum only - never GSTN verification)."""
    if registration_type not in RELAXED_TYPES:
        return validate_gstin(value)
    gstin = normalize_gstin(value)
    if not re.fullmatch(r"[0-9A-Z]{15}", gstin):
        return GstinResult(False, gstin, ["This identifier must be 15 letters and digits."])
    state = gstin[:2] if gstin[:2] in STATES else None
    return GstinResult(True, gstin, [], state, STATES[state][0] if state else None)


def validate_pan(value: str) -> bool:
    return bool(_PAN_RE.match(re.sub(r"\s+", "", value or "").upper()))


def normalize_pan(value: str) -> str:
    return re.sub(r"\s+", "", value or "").upper()


def is_composition(registration_type: str) -> bool:
    return registration_type == "composition"
