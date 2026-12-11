"""Money and quantity arithmetic. Everything is `Decimal`; floats never touch an amount.

Rounding policy (documented in docs/ARCHITECTURE.md): every stored amount is quantized to 2 places with ROUND_HALF_UP
at the moment it is computed, so what is stored is exactly what is posted, and sums of stored values are exact.
"""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

ZERO = Decimal("0.00")
_TWO = Decimal("0.01")
_FOUR = Decimal("0.0001")
_ONE = Decimal("1")


def q2(value: Decimal) -> Decimal:
    """Quantize to paise."""
    return value.quantize(_TWO, rounding=ROUND_HALF_UP)


def q4(value: Decimal) -> Decimal:
    return value.quantize(_FOUR, rounding=ROUND_HALF_UP)


def round_rupee(value: Decimal) -> Decimal:
    """Round to the nearest whole rupee (0.50 rounds up), keeping two decimals for storage."""
    return value.quantize(_ONE, rounding=ROUND_HALF_UP).quantize(_TWO)


def dec(value: object, *, field: str = "value") -> Decimal:
    """Parse user input to Decimal without ever going through float. Raises ValueError with a readable message."""
    if isinstance(value, Decimal):
        out = value
    elif isinstance(value, bool) or value is None:
        raise ValueError(f"{field} must be a number")
    elif isinstance(value, int):
        out = Decimal(value)
    elif isinstance(value, float):
        out = Decimal(repr(value))
    else:
        try:
            out = Decimal(str(value).strip())
        except InvalidOperation as exc:
            raise ValueError(f"{field} must be a number") from exc
    if not out.is_finite():
        raise ValueError(f"{field} must be a finite number")
    return out


def money_str(value: Decimal) -> str:
    """JSON representation of money: a string, so no client can lose precision through a float."""
    return format(q2(value), "f")
