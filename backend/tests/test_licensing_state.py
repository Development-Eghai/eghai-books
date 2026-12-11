"""The licence state machine is a pure function, so every rule is tested table-style (Test D: expiration)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.services.licensing import BLOCKED, FULL, READ_ONLY, derive_state

NOW = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)
D = timedelta


def st(**over):
    base = dict(tenant_status="active", approval_status="approved", sub_status="trial", lic_status="active", lic_type="trial",
                starts_at=NOW - D(days=3), expires_at=NOW + D(days=11), grace_days=0, now=NOW, expiry_policy="read_only")
    base.update(over)
    return derive_state(**base)


def test_valid_trial_has_full_access():
    r = st()
    assert (r.state, r.access) == ("trial", FULL)


def test_trial_expired_is_read_only_by_default_policy():
    r = st(expires_at=NOW - D(hours=1))
    assert (r.state, r.access) == ("expired", READ_ONLY)


def test_expired_with_block_all_policy_is_blocked():
    assert st(expires_at=NOW - D(days=1), expiry_policy="block_all").access == BLOCKED


def test_grace_period_keeps_full_access_with_warning():
    r = st(sub_status="active", lic_type="paid", expires_at=NOW - D(days=2), grace_days=7)
    assert (r.state, r.access) == ("grace_period", FULL)
    assert r.grace_ends_at == NOW - D(days=2) + D(days=7)


def test_after_grace_expires_read_only():
    r = st(sub_status="active", lic_type="paid", expires_at=NOW - D(days=8), grace_days=7)
    assert (r.state, r.access) == ("expired", READ_ONLY)


def test_lifetime_never_expires_even_in_year_2100():
    far = datetime(2100, 1, 1, tzinfo=timezone.utc)
    r = st(sub_status="free_approved", lic_type="lifetime", expires_at=None, now=far)
    assert (r.state, r.access) == ("lifetime", FULL)


def test_free_approved_with_expiry_follows_dates():
    assert st(sub_status="free_approved", lic_type="free", expires_at=NOW + D(days=90)).state == "free_approved"
    assert st(sub_status="free_approved", lic_type="free", expires_at=NOW - D(days=1)).access == READ_ONLY


@pytest.mark.parametrize("over,state", [
    (dict(tenant_status="suspended"), "suspended"),
    (dict(sub_status="suspended"), "suspended"),
    (dict(lic_status="suspended"), "suspended"),
    (dict(tenant_status="terminated"), "terminated"),
    (dict(tenant_status="closed"), "terminated"),
    (dict(sub_status="terminated"), "terminated"),
    (dict(lic_status="revoked"), "terminated"),
    (dict(approval_status="pending"), "pending_approval"),
    (dict(sub_status="pending_approval"), "pending_approval"),
    (dict(sub_status="pending_payment"), "pending_payment"),
    (dict(approval_status="rejected"), "rejected"),
    (dict(tenant_status="pending_setup"), "setup_incomplete"),
    (dict(sub_status=None, starts_at=None), "none"),
    (dict(starts_at=NOW + D(days=1)), "not_started"),
])
def test_blocking_states(over, state):
    r = st(**over)
    assert (r.state, r.access) == (state, BLOCKED)


def test_suspension_beats_a_valid_lifetime_licence():
    assert st(sub_status="free_approved", lic_type="lifetime", expires_at=None, tenant_status="suspended").access == BLOCKED


def test_cancelled_keeps_access_until_period_end_then_expires_without_grace():
    live = st(sub_status="cancelled", lic_type="paid", expires_at=NOW + D(days=5), grace_days=7)
    assert (live.state, live.access) == ("cancelled", FULL)
    gone = st(sub_status="cancelled", lic_type="paid", expires_at=NOW - D(hours=1), grace_days=7)
    assert (gone.state, gone.access) == ("expired", READ_ONLY)


def test_boundary_exactly_at_expiry_is_still_valid():
    assert st(expires_at=NOW).access == FULL
