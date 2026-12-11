"""Security primitives: password hashing/policy, tokens, OTP, encryption-at-rest for TOTP secrets."""
from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings

# Argon2id with library defaults (RFC 9106 low-memory profile). Parameters are embedded in each hash,
# so they can be raised later and hashes are transparently upgraded at next login (needs_rehash).
_hasher = PasswordHasher()

_COMMON = {
    "password", "password1", "password12", "password123", "qwerty123", "qwertyuiop", "12345678", "123456789",
    "1234567890", "iloveyou1", "admin123", "welcome1", "welcome123", "letmein123", "abc12345", "india@123",
    "eghai123", "eghai@123", "books123", "passw0rd", "p@ssw0rd", "changeme1", "test@1234", "qwerty@123",
}


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False
    except Exception:  # corrupt hash etc. - treat as failure, never raise to the caller
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return _hasher.check_needs_rehash(password_hash)
    except InvalidHashError:
        return True


# A valid hash of a random password, used to spend equal time when the account does not exist (anti-enumeration).
DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def password_problems(password: str, *, email: str = "", name: str = "") -> list[str]:
    """Return human-readable problems; empty list means the password is acceptable."""
    problems: list[str] = []
    if len(password) < 10:
        problems.append("Use at least 10 characters.")
    if len(password) > 128:
        problems.append("Use at most 128 characters.")
    classes = sum(
        bool(re.search(p, password)) for p in (r"[a-z]", r"[A-Z]", r"\d", r"[^A-Za-z0-9]")
    )
    if classes < 3:
        problems.append("Mix at least three of: lowercase, uppercase, numbers, symbols.")
    low = password.lower()
    if low in _COMMON or re.fullmatch(r"(.)\1{5,}", password):
        problems.append("This password is too common or too simple.")
    local = email.split("@")[0].lower() if email else ""
    if local and len(local) >= 4 and local in low:
        problems.append("Do not include your email name in the password.")
    for part in name.lower().split():
        if len(part) >= 4 and part in low:
            problems.append("Do not include your name in the password.")
            break
    return problems


def new_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def safe_equal(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def new_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(user_id: str, otp: str) -> str:
    """OTPs are low-entropy, so bind them to the user and the server secret (HMAC) before storing."""
    return hmac.new(settings.secret_key.encode(), f"otp:{user_id}:{otp}".encode(), hashlib.sha256).hexdigest()


def _fernet() -> Fernet:
    key = hashlib.sha256(("eghai-books/totp/" + settings.secret_key).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt_secret(plain: str) -> str:
    return _fernet().encrypt(plain.encode()).decode()


def decrypt_secret(token: str) -> str | None:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken:
        return None


def mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    return (local[:1] + "***@" + domain) if local else email
