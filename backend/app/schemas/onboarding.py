"""Server-side validation for every onboarding wizard step. The browser validates too, but this is authoritative."""
from __future__ import annotations

import re
import uuid
from datetime import date
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.domain import gst

Constitution = Literal[tuple(gst.CONSTITUTIONS)]  # type: ignore[valid-type]
Industry = Literal[tuple(gst.INDUSTRIES)]  # type: ignore[valid-type]
RegType = Literal[tuple(gst.REGISTRATION_TYPES)]  # type: ignore[valid-type]
LANGUAGES = ("en", "ta", "hi", "te", "kn", "ml", "mr", "bn", "gu")
CURRENCIES = ("INR", "USD", "EUR", "GBP", "AED", "SGD")
_PHONE = re.compile(r"^[0-9+\-() ]{7,20}$")


def _clean(v: str | None) -> str | None:
    v = (v or "").strip()
    return v or None


class BusinessStep(BaseModel):
    business_name: str = Field(min_length=2, max_length=200)
    legal_name: str = Field(min_length=2, max_length=250)
    trade_name: str | None = Field(default=None, max_length=250)
    business_type: Constitution
    industry: Industry
    description: str | None = Field(default=None, max_length=500)
    country: str = "IN"
    state_code: str
    district: str = Field(min_length=2, max_length=100)
    city: str = Field(min_length=2, max_length=100)
    address_line1: str = Field(min_length=3, max_length=200)
    address_line2: str | None = Field(default=None, max_length=200)
    pin_code: str
    business_email: EmailStr | None = None
    business_phone: str | None = None
    website: str | None = Field(default=None, max_length=300)
    pan: str | None = None
    fy_start_month: int = Field(default=4, ge=1, le=12)
    base_currency: Literal[CURRENCIES] = "INR"  # type: ignore[valid-type]
    language: Literal[LANGUAGES] = "en"  # type: ignore[valid-type]
    timezone: str = "Asia/Kolkata"

    @field_validator("business_name", "legal_name", "district", "city", "address_line1", mode="before")
    @classmethod
    def _strip(cls, v):
        return " ".join(v.split()) if isinstance(v, str) else v

    @field_validator("trade_name", "description", "address_line2", "business_phone", mode="before")
    @classmethod
    def _blank_to_none(cls, v):
        return _clean(v) if isinstance(v, str) or v is None else v

    @field_validator("business_email", mode="before")
    @classmethod
    def _email_blank(cls, v):
        return _clean(v) if isinstance(v, str) or v is None else v

    @field_validator("country")
    @classmethod
    def _country(cls, v: str) -> str:
        v = v.strip().upper()
        if v != "IN":
            raise ValueError("eGhai Books currently supports businesses in India.")
        return v

    @field_validator("state_code")
    @classmethod
    def _state(cls, v: str) -> str:
        if v not in gst.STATES:
            raise ValueError("Choose a valid state or union territory.")
        return v

    @field_validator("pin_code")
    @classmethod
    def _pin(cls, v: str) -> str:
        v = v.strip()
        if not re.fullmatch(r"[1-9][0-9]{5}", v):
            raise ValueError("Enter a valid 6-digit PIN code.")
        return v

    @field_validator("business_phone")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        if v is not None and not _PHONE.match(v):
            raise ValueError("Enter a valid phone number.")
        return v

    @field_validator("website", mode="before")
    @classmethod
    def _site(cls, v):
        v = _clean(v) if isinstance(v, str) or v is None else v
        if v is None:
            return None
        if not re.match(r"^https?://", v, re.I):
            v = "https://" + v
        if not re.fullmatch(r"https?://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/\S*)?", v):
            raise ValueError("Enter a valid website address.")
        return v

    @field_validator("pan", mode="before")
    @classmethod
    def _pan(cls, v):
        v = _clean(v) if isinstance(v, str) or v is None else v
        if v is None:
            return None
        v = gst.normalize_pan(v)
        if not gst.validate_pan(v):
            raise ValueError("A PAN has 10 characters, like ABCDE1234F.")
        return v

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v: str) -> str:
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError, OSError) as exc:
            raise ValueError("Choose a valid time zone.") from exc
        return v


class GstRegistrationInput(BaseModel):
    registration_type: RegType
    gstin: str | None = None
    state_code: str | None = None
    effective_from: date | None = None
    filing_frequency: Literal["monthly", "quarterly_qrmp"] | None = None
    legal_name: str | None = Field(default=None, max_length=250)
    trade_name: str | None = Field(default=None, max_length=250)

    @field_validator("gstin", "legal_name", "trade_name", mode="before")
    @classmethod
    def _blank(cls, v):
        return _clean(v) if isinstance(v, str) or v is None else v


class GstStep(BaseModel):
    registered: bool
    registrations: list[GstRegistrationInput] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def _rules(self) -> "GstStep":
        if not self.registered:
            self.registrations = []
            return self
        if not self.registrations:
            raise ValueError("Add at least one GST registration, or choose 'Not registered'.")
        seen: set[str] = set()
        today = date.today()
        for i, r in enumerate(self.registrations):
            where = f"Registration {i + 1}: " if len(self.registrations) > 1 else ""
            if r.registration_type == "unregistered":
                raise ValueError(f"{where}Choose a registration type, or select 'Not registered under GST'.")
            if not r.gstin:
                raise ValueError(f"{where}Enter the GSTIN.")
            res = gst.validate_registration_gstin(r.gstin, r.registration_type)
            if not res.valid:
                raise ValueError(f"{where}{res.errors[0]}")
            r.gstin = res.gstin
            if res.gstin in seen:
                raise ValueError(f"{where}This GSTIN is entered twice.")
            seen.add(res.gstin)
            if res.state_code is None:
                if not r.state_code or r.state_code not in gst.STATES:
                    raise ValueError(f"{where}Choose the state of registration.")
            else:
                if r.state_code and r.state_code != res.state_code:
                    raise ValueError(f"{where}The state does not match the GSTIN (it starts with {res.state_code} = {res.state_name}).")
                r.state_code = res.state_code
            if r.effective_from is None:
                raise ValueError(f"{where}Enter the registration effective date.")
            if r.effective_from > today:
                raise ValueError(f"{where}The effective date cannot be in the future.")
            if r.registration_type == "composition":
                r.filing_frequency = r.filing_frequency or "quarterly_qrmp"
            elif r.registration_type in ("regular", "sez_unit", "sez_developer", "casual_taxable_person", "non_resident_taxable_person"):
                r.filing_frequency = r.filing_frequency or "monthly"
        return self


class PreferencesStep(BaseModel):
    maintains_inventory: bool = False
    sells: Literal["products", "services", "both"] = "both"
    uses_barcode: bool = False
    serial_tracking: bool = False
    multi_branch: bool = False
    batch_expiry: bool = False
    cost_centres: bool = False
    purchase_management: bool = True
    payroll_separately: bool = False

    @model_validator(mode="after")
    def _consistency(self) -> "PreferencesStep":
        if (self.uses_barcode or self.serial_tracking or self.batch_expiry) and not self.maintains_inventory:
            raise ValueError("Barcode, serial-number and batch tracking need inventory. Turn on 'maintain inventory' or switch those off.")
        return self


class PlanStep(BaseModel):
    plan_id: uuid.UUID
    billing_interval: Literal["monthly", "annual"] = "monthly"


STEP_MODELS: dict[str, type[BaseModel]] = {
    "business": BusinessStep, "gst": GstStep, "preferences": PreferencesStep, "plan": PlanStep,
}
STEP_ORDER = ["business", "gst", "preferences", "plan"]
