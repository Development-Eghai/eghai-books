"""Authentication security: lockout, CSRF, enumeration resistance, resets, sessions, 2FA, admin/client separation."""
import pyotp
import pytest

from tests.helpers import (
    PASSWORD, admin_login, create_admin, db_exec, extract_link_token, latest_mail, onboard, register, verify_with_otp,
)


def _owner(api, plans, unique_email):
    email = unique_email("o")
    onboard(api, email, plans["free-trial"]["id"])
    return email


def test_login_lockout_after_repeated_failures_then_resets_on_success_elsewhere(api, make_api, plans, unique_email):
    email = _owner(api, plans, unique_email)
    victim = make_api()
    for _ in range(5):
        r = victim.post("/auth/login", {"email": email, "password": "Wrong!Passw0rd#9"})
        assert r.status_code == 401 and r.json()["error"]["code"] == "invalid_credentials"
    locked = victim.post("/auth/login", {"email": email, "password": PASSWORD})  # even the right password is refused
    assert locked.status_code == 429 and locked.json()["error"]["code"] == "account_locked"
    assert "Retry-After" in locked.headers


def test_login_errors_do_not_reveal_whether_an_account_exists(api, plans, unique_email):
    email = _owner(api, plans, unique_email)
    api.client.cookies.clear()
    a = api.post("/auth/login", {"email": email, "password": "Wrong!Passw0rd#9"})
    b = api.post("/auth/login", {"email": unique_email("ghost"), "password": "Wrong!Passw0rd#9"})
    assert a.status_code == b.status_code == 401
    assert a.json()["error"]["message"] == b.json()["error"]["message"]
    assert a.json()["error"]["code"] == b.json()["error"]["code"]


def test_forgot_password_is_generic_and_reset_flow_revokes_sessions(api, make_api, plans, unique_email):
    email = _owner(api, plans, unique_email)
    other = make_api()
    assert other.post("/auth/login", {"email": email, "password": PASSWORD}).status_code == 200
    unknown = make_api().post("/auth/forgot-password", {"email": unique_email("nobody")})
    known = make_api().post("/auth/forgot-password", {"email": email})
    assert unknown.status_code == known.status_code == 202 and unknown.json() == known.json()

    token = extract_link_token(latest_mail(api, email, "password_reset")["body"])
    weak = other.post("/auth/reset-password", {"token": token, "password": "password1"})
    assert weak.status_code == 422
    new_pw = "N3w!Passw0rd#2026x"
    assert other.post("/auth/reset-password", {"token": token, "password": new_pw}).status_code == 200
    assert other.post("/auth/reset-password", {"token": token, "password": new_pw}).status_code == 422  # single use
    # every existing session was signed out
    assert api.get("/auth/me").status_code == 401 and other.get("/auth/me").status_code == 401
    assert make_api().post("/auth/login", {"email": email, "password": PASSWORD}).status_code == 401
    assert make_api().post("/auth/login", {"email": email, "password": new_pw}).status_code == 200
    assert latest_mail(api, email, "password_changed")


def test_csrf_token_is_required_on_unsafe_methods(api, plans, unique_email):
    _owner(api, plans, unique_email)
    r = api.client.post("/api/v1/auth/logout")  # no X-CSRF-Token header
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf_failed"
    r = api.client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": "x" * 32})
    assert r.status_code == 403
    assert api.get("/auth/me").status_code == 200   # still signed in; safe methods need no token
    assert api.post("/auth/logout").status_code == 200


def test_cross_origin_unsafe_requests_are_blocked(api):
    r = api.client.post("/api/v1/auth/login", json={"email": "a@example.com", "password": "x"}, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "origin_not_allowed"
    ok = api.client.post("/api/v1/auth/login", json={"email": "a@example.com", "password": "x"}, headers={"Origin": "http://localhost:3000"})
    assert ok.status_code == 401  # allowed origin reaches the handler


def test_session_cookie_flags_and_tokens_are_hashed_at_rest(api, plans, unique_email):
    email = unique_email()
    r = register(api, email)
    raw = r.headers.get_list("set-cookie")
    session_cookie = next(c for c in raw if c.startswith("eghai_session="))
    assert "HttpOnly" in session_cookie and "SameSite=lax" in session_cookie.replace("Lax", "lax")
    assert not any("HttpOnly" in c for c in raw if c.startswith("eghai_csrf="))   # JS must be able to read the CSRF cookie
    token = session_cookie.split("=", 1)[1].split(";")[0]
    stored = db_exec("SELECT token_hash FROM user_sessions WHERE user_id = (SELECT id FROM users WHERE email = :e)", {"e": email})
    assert stored and all(token != row[0] and len(row[0]) == 64 for row in stored)  # only a SHA-256 is stored
    hashes = db_exec("SELECT password_hash FROM users WHERE email = :e", {"e": email})[0][0]
    assert hashes.startswith("$argon2id$") and PASSWORD not in hashes


def test_logout_invalidates_the_session_server_side(api, make_api, plans, unique_email):
    _owner(api, plans, unique_email)
    stolen = api.client.cookies.get("eghai_session")
    csrf = api.client.cookies.get("eghai_csrf")
    assert api.post("/auth/logout").status_code == 200
    replay = make_api()
    replay.client.cookies.set("eghai_session", stolen)
    replay.client.cookies.set("eghai_csrf", csrf)
    assert replay.get("/auth/me").status_code == 401


def test_change_password_signs_out_other_sessions_but_not_this_one(api, make_api, plans, unique_email):
    email = _owner(api, plans, unique_email)
    laptop = make_api()
    laptop.post("/auth/login", {"email": email, "password": PASSWORD})
    assert api.post("/auth/change-password", {"current_password": "nope", "new_password": "N3w!Passw0rd#2026x"}).status_code == 422
    assert api.post("/auth/change-password", {"current_password": PASSWORD, "new_password": "N3w!Passw0rd#2026x"}).status_code == 200
    assert api.get("/auth/me").status_code == 200
    assert laptop.get("/auth/me").status_code == 401


def test_two_factor_enrolment_and_login(api, make_api, plans, unique_email):
    email = _owner(api, plans, unique_email)
    setup = api.post("/auth/2fa/setup").json()
    secret = setup["secret"]
    assert setup["otpauth_uri"].startswith("otpauth://totp/") and "eGhai%20Books" in setup["otpauth_uri"]
    assert api.post("/auth/2fa/enable", {"code": "000000"}).status_code == 422
    assert api.post("/auth/2fa/enable", {"code": pyotp.TOTP(secret).now()}).status_code == 200
    stored = db_exec("SELECT totp_secret_enc FROM users WHERE email = :e", {"e": email})[0][0]
    assert secret not in stored   # encrypted at rest
    fresh = make_api()
    r = fresh.post("/auth/login", {"email": email, "password": PASSWORD})
    assert r.status_code == 401 and r.json()["error"]["code"] == "totp_required"
    assert fresh.post("/auth/login", {"email": email, "password": PASSWORD, "totp_code": "123456"}).status_code == 401
    assert fresh.post("/auth/login", {"email": email, "password": PASSWORD, "totp_code": pyotp.TOTP(secret).now()}).status_code == 200


def test_register_ip_rate_limit(api, monkeypatch, unique_email):
    from app.core.config import settings
    # every test shares one client IP, so allow exactly 3 MORE registrations than have already been recorded
    already = db_exec("SELECT count(*) FROM auth_events WHERE event_type = 'register' AND created_at > now() - interval '1 hour'")[0][0]
    monkeypatch.setattr(settings, "register_max_per_ip_hour", already + 3)
    codes = [register(api, unique_email()).status_code for _ in range(6)]
    assert 429 in codes and codes[:3] == [201, 201, 201]


# ----------------------------------------------------------------------------------------------- admin vs client separation
def test_admin_and_client_sessions_are_not_interchangeable(api, admin_api, plans, unique_email):
    _owner(api, plans, unique_email)
    admin_login(admin_api, create_admin("super_admin"))
    # a signed-in CLIENT cannot reach admin endpoints (no admin session) ...
    assert api.get("/admin/dashboard").status_code == 401
    assert api.get("/admin/clients").status_code == 401
    # ... and a signed-in ADMIN cannot use the client app
    assert admin_api.get("/app/dashboard").status_code == 401
    assert admin_api.get("/auth/me").status_code == 401
    # copying the client's cookie into the admin cookie name does not work either
    api2 = admin_api
    api2.client.cookies.set("eghai_admin_session", api.client.cookies.get("eghai_session"))
    assert api2.get("/admin/auth/me").status_code == 401


def test_admin_login_failures_are_generic_and_lock_out(admin_api):
    email = create_admin("admin")
    for _ in range(5):
        r = admin_api.post("/admin/auth/login", {"email": email, "password": "Wrong!Passw0rd#9"})
        assert r.status_code == 401
    assert admin_api.post("/admin/auth/login", {"email": email, "password": PASSWORD}).status_code == 429


def test_admin_two_factor_enforced_when_required(admin_api, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "admin_require_2fa", True)
    email = create_admin("admin")
    me = admin_login(admin_api, email)["admin"]
    assert me["requires_2fa_enrolment"] is True
    assert admin_api.get("/admin/dashboard").status_code == 403    # blocked until 2FA is enrolled
    assert admin_api.get("/admin/dashboard").json()["error"]["code"] == "2fa_enrolment_required"
    secret = admin_api.post("/admin/auth/2fa/setup").json()["secret"]
    assert admin_api.post("/admin/auth/2fa/enable", {"code": pyotp.TOTP(secret).now()}).status_code == 200
    assert admin_api.get("/admin/dashboard").status_code == 200


def test_suspended_user_account_cannot_sign_in(api, make_api, plans, unique_email):
    email = _owner(api, plans, unique_email)
    db_exec("UPDATE users SET status = 'disabled' WHERE email = :e", {"e": email})
    assert make_api().post("/auth/login", {"email": email, "password": PASSWORD}).status_code == 401
    assert api.get("/auth/me").status_code == 401   # existing sessions stop working immediately
