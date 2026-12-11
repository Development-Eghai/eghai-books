"""Stable, client-safe error model. Clients never see exception text, SQL or constraint names."""
from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.logging import request_id_var

log = logging.getLogger("eghai.errors")


class AppError(Exception):
    status_code = 400
    code = "error"
    default_message = "Something went wrong."

    def __init__(
        self,
        message: str | None = None,
        *,
        code: str | None = None,
        status_code: int | None = None,
        fields: dict[str, str] | None = None,
        headers: dict[str, str] | None = None,
        extra: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message or self.default_message)
        self.message = message or self.default_message
        if code:
            self.code = code
        if status_code:
            self.status_code = status_code
        self.fields = fields
        self.headers = headers
        self.extra = extra


class ValidationFailed(AppError):
    status_code, code, default_message = 422, "validation_error", "Please correct the highlighted fields."


class Unauthenticated(AppError):
    status_code, code, default_message = 401, "unauthenticated", "Please sign in to continue."


class Forbidden(AppError):
    status_code, code, default_message = 403, "forbidden", "You do not have permission to do this."


class PermissionDenied(Forbidden):
    code = "permission_denied"


class NotFound(AppError):
    status_code, code, default_message = 404, "not_found", "We could not find what you were looking for."


class Conflict(AppError):
    status_code, code, default_message = 409, "conflict", "This conflicts with existing data."


class RateLimited(AppError):
    status_code, code, default_message = 429, "rate_limited", "Too many attempts. Please wait and try again."


class LicenseError(Forbidden):
    code = "license_error"


class LicenseExpired(LicenseError):
    code, default_message = "license_expired", "Your subscription has expired. Renew to continue making changes."


class FeatureNotEntitled(LicenseError):
    code, default_message = "feature_not_entitled", "This feature is not included in your current plan."


class LimitReached(LicenseError):
    code, default_message = "limit_reached", "You have reached the limit of your current plan."


class TenantSuspended(LicenseError):
    code, default_message = "tenant_suspended", "This account is suspended. Please contact support."


def _body(code: str, message: str, fields: dict[str, str] | None = None, extra: dict[str, Any] | None = None) -> dict:
    err: dict[str, Any] = {"code": code, "message": message, "request_id": request_id_var.get()}
    if fields:
        err["fields"] = fields
    if extra:
        err["details"] = extra
    return {"error": err}


def _friendly(e: dict[str, Any]) -> str:
    """Plain-language message for a Pydantic validation error (never expose 'Input should be a valid decimal' to a user)."""
    t, ctx, msg = e.get("type", ""), e.get("ctx") or {}, str(e.get("msg", "Invalid value"))
    if msg.startswith("Value error, "):
        return msg[len("Value error, "):]             # our own validators already write user-facing text
    table: dict[str, str] = {
        "missing": "This field is required.",
        "decimal_parsing": "Enter a valid number.", "decimal_type": "Enter a valid number.", "float_parsing": "Enter a valid number.",
        "int_parsing": "Enter a whole number.", "int_type": "Enter a whole number.",
        "decimal_max_digits": "That number has too many digits.", "decimal_whole_digits": "That number has too many digits.",
        "uuid_parsing": "Choose a valid option.", "uuid_type": "Choose a valid option.",
        "date_parsing": "Enter a valid date.", "date_type": "Enter a valid date.", "date_from_datetime_parsing": "Enter a valid date.",
        "literal_error": "Choose one of the allowed options.", "enum": "Choose one of the allowed options.",
        "bool_parsing": "Choose yes or no.", "bool_type": "Choose yes or no.",
        "extra_forbidden": "This field is not accepted.", "string_type": "Enter text.",
        "string_pattern_mismatch": "This value is not in the expected format.",
    }
    if t in table:
        return table[t]
    if t == "decimal_max_places":
        n = ctx.get("decimal_places", 2)
        return f"Use at most {n} decimal place{'s' if n != 1 else ''}."
    if t in ("greater_than", "less_than", "greater_than_equal", "less_than_equal"):
        key = {"greater_than": "gt", "less_than": "lt", "greater_than_equal": "ge", "less_than_equal": "le"}[t]
        v = ctx.get(key)
        word = {"gt": "greater than", "lt": "less than", "ge": "at least", "le": "at most"}[key]
        return f"Must be {word} {v}." if v is not None else "This value is out of range."
    if t == "string_too_short":
        n = ctx.get("min_length", 1)
        return f"Enter at least {n} character{'s' if n != 1 else ''}."
    if t == "string_too_long":
        return f"Use at most {ctx.get('max_length', 'the allowed number of')} characters."
    if t == "too_short":
        n = ctx.get("min_length", 1)
        return f"Add at least {n} item{'s' if n != 1 else ''}."
    if t == "too_long":
        return f"At most {ctx.get('max_length', 'the allowed number of')} items are allowed."
    return msg


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            _body(exc.code, exc.message, exc.fields, exc.extra), status_code=exc.status_code, headers=exc.headers
        )

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for e in exc.errors():
            loc = [str(p) for p in e.get("loc", []) if p not in ("body", "query", "path")]
            fields[".".join(loc) or "_"] = _friendly(e)
        return JSONResponse(
            _body("validation_error", "Please correct the highlighted fields.", fields), status_code=422
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {401: "unauthenticated", 403: "forbidden", 404: "not_found", 405: "method_not_allowed"}.get(
            exc.status_code, "http_error"
        )
        msg = {404: "We could not find what you were looking for."}.get(exc.status_code, "The request could not be completed.")
        return JSONResponse(_body(code, msg), status_code=exc.status_code, headers=getattr(exc, "headers", None))

    @app.exception_handler(IntegrityError)
    async def _integrity(_: Request, exc: IntegrityError) -> JSONResponse:
        log.warning("integrity_error", extra={"detail": str(exc.orig)[:300]})
        return JSONResponse(
            _body("conflict", "This change conflicts with existing data. Refresh and try again."), status_code=409
        )

    @app.exception_handler(SQLAlchemyError)
    async def _db(_: Request, exc: SQLAlchemyError) -> JSONResponse:
        log.exception("database_error")
        return JSONResponse(_body("server_error", "A server error occurred. Please try again."), status_code=500)

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled_error")
        return JSONResponse(_body("server_error", "A server error occurred. Please try again."), status_code=500)
