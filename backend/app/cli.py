"""Operational command line: `python -m app.cli <command>`.

  seed-plans [--activate]       create the example plans (PLACEHOLDER prices - set real prices in the admin console)
  create-admin --email ...      create an eGhai staff user (password read from the terminal or BOOTSTRAP_ADMIN_PASSWORD)
  verify-audit                  recompute every audit hash chain and report the first break
  run-jobs [--loop N]           expire subscriptions, purge old data, deliver queued email
  export-openapi [path]         write the OpenAPI document
"""
from __future__ import annotations

import argparse
import getpass
import json
import os
import sys
import time
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select

from app.core.db import system_scope
from app.domain import features
from app.domain.permissions import ADMIN_ROLES
from app.models.subscriptions import Plan, PlanFeature

# Example catalogue from the master brief. Prices are PLACEHOLDERS for eGhai to replace; paid plans are created as drafts
# (not shown publicly) unless --activate is passed. Nothing here is a commercial commitment.
ALL = [f.key for f in features.BUILT_FEATURES]
CORE = ["feature.accounting", "feature.sales", "feature.purchase", "feature.gst", "feature.banking", "feature.data_export"]
PLANS = [
    dict(code="free-trial", name="Free Trial", kind="trial", tagline="Try eGhai Books with core accounting", trial_days=14,
         monthly_price=None, annual_price=None, max_users=2, max_companies=1, max_branches=1, storage_mb=512, display_order=10,
         features=CORE, gst_treatment="exempt", gst_rate_percent=0),
    dict(code="starter", name="Starter", kind="paid", tagline="For small businesses", trial_days=14, monthly_price="499.00",
         annual_price="4990.00", max_users=3, max_companies=1, max_branches=1, storage_mb=2048, display_order=20,
         features=CORE),
    dict(code="professional", name="Professional", kind="paid", tagline="For growing businesses", trial_days=14,
         monthly_price="999.00", annual_price="9990.00", max_users=10, max_companies=2, max_branches=5, storage_mb=10240,
         display_order=30, is_featured=True,
         features=CORE + ["feature.custom_roles"]),
    dict(code="business", name="Business", kind="paid", tagline="For distributors and multi-user businesses", trial_days=14,
         monthly_price="1999.00", annual_price="19990.00", max_users=25, max_companies=5, max_branches=20, storage_mb=51200,
         display_order=40, features=[k for k in ALL if k not in ("feature.api_access",)]),
    dict(code="enterprise", name="Enterprise", kind="enterprise", tagline="For large organisations - contact sales", trial_days=14,
         monthly_price=None, annual_price=None, max_users=None, max_companies=None, max_branches=None, storage_mb=None,
         display_order=50, features=ALL),
]


def cmd_seed_plans(args) -> int:
    created = 0
    with system_scope() as db:
        for spec in PLANS:
            if db.execute(select(Plan.id).where(Plan.code == spec["code"])).first():
                continue
            spec = dict(spec)
            feats = spec.pop("features")
            for k in ("monthly_price", "annual_price"):
                spec[k] = Decimal(spec[k]) if spec.get(k) else None
            active = args.activate or spec["kind"] == "trial"
            plan = Plan(status="active" if active else "draft", **spec)
            db.add(plan)
            db.flush()
            for k in sorted(set(feats) | features.BASELINE_FEATURES):
                db.add(PlanFeature(plan_id=plan.id, feature_key=k, enabled=True))
            created += 1
    print(f"Created {created} plan(s). Review names, prices and limits in the admin console (Plans).")
    return 0


def cmd_create_admin(args) -> int:
    from app.services.auth import create_admin_user

    if args.role not in ADMIN_ROLES:
        print(f"Role must be one of: {', '.join(ADMIN_ROLES)}", file=sys.stderr)
        return 2
    password = os.environ.get("BOOTSTRAP_ADMIN_PASSWORD") or getpass.getpass("Password: ")
    if not os.environ.get("BOOTSTRAP_ADMIN_PASSWORD") and password != getpass.getpass("Repeat password: "):
        print("Passwords do not match.", file=sys.stderr)
        return 2
    with system_scope() as db:
        admin = create_admin_user(db, email=args.email, full_name=args.name or args.email.split("@")[0], password=password, role=args.role)
        print(f"Created {admin.role} {admin.email} ({admin.id}). Enrol two-factor authentication at first sign-in.")
    return 0


def cmd_verify_audit(_args) -> int:
    from app.services import audit

    with system_scope() as db:
        reports = [audit.verify_chain(db, k) for k in audit.list_chain_keys(db)]
    bad = [r for r in reports if not r.ok]
    print(f"Chains: {len(reports)}  Records: {sum(r.records for r in reports)}  Broken: {len(bad)}")
    for r in bad:
        print(f"  BROKEN chain={r.chain_key} first_bad_id={r.first_bad_id}: {r.reason}")
    return 1 if bad else 0


def cmd_run_jobs(args) -> int:
    from app.services import jobs

    while True:
        print(json.dumps(jobs.run_all()))
        if not args.loop:
            return 0
        time.sleep(args.loop)


def cmd_export_openapi(args) -> int:
    from app.main import app

    path = Path(args.path)
    path.write_text(json.dumps(app.openapi(), indent=2), encoding="utf-8")
    print(f"Wrote {path}")
    return 0


def main() -> int:
    p = argparse.ArgumentParser(prog="app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("seed-plans"); s.add_argument("--activate", action="store_true"); s.set_defaults(fn=cmd_seed_plans)
    a = sub.add_parser("create-admin"); a.add_argument("--email", required=True); a.add_argument("--name")
    a.add_argument("--role", default="super_admin"); a.set_defaults(fn=cmd_create_admin)
    v = sub.add_parser("verify-audit"); v.set_defaults(fn=cmd_verify_audit)
    j = sub.add_parser("run-jobs"); j.add_argument("--loop", type=int, default=0, help="repeat every N seconds"); j.set_defaults(fn=cmd_run_jobs)
    o = sub.add_parser("export-openapi"); o.add_argument("path", nargs="?", default="../docs/openapi.json"); o.set_defaults(fn=cmd_export_openapi)
    args = p.parse_args()
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
