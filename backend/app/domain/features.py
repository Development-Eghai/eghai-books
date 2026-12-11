"""Registry of licensable features and numeric limits. The licensing engine only knows keys defined here."""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class FeatureDef:
    key: str
    label: str
    group: str
    description: str = ""
    # False = the key exists (old plans may hold it) but nothing in the product implements it, so it is never listed on the
    # pricing page or offered in the plan editor. Flip to True only when the feature really works.
    built: bool = True


FEATURES: list[FeatureDef] = [
    FeatureDef("feature.accounting", "Core accounting", "Accounting", "Ledgers, vouchers, double-entry books."),
    FeatureDef("feature.sales", "Sales & invoicing", "Sales"),
    FeatureDef("feature.purchase", "Purchase management", "Purchase"),
    FeatureDef("feature.gst", "GST & tax reports", "Taxation"),
    FeatureDef("feature.inventory", "Stock quantities & valuation", "Inventory",
               "Stock moves with invoices, bills and returns; opening stock, adjustments, stock summary and item ledger."),
    FeatureDef("feature.barcode", "Barcode scanning", "Inventory",
               "Give products a barcode and scan them into invoices and bills with any USB or Bluetooth scanner."),
    FeatureDef("feature.serial_tracking", "Serial number & warranty tracking", "Inventory", built=False),
    FeatureDef("feature.batch_expiry", "Batch & expiry tracking", "Inventory", built=False),
    FeatureDef("feature.banking", "Banking & reconciliation", "Accounting"),
    FeatureDef("feature.cost_centres", "Cost centres", "Accounting", built=False),
    FeatureDef("feature.multi_branch", "Multiple branches & godowns", "Business", built=False),
    FeatureDef("feature.multi_company", "Multiple companies", "Business", built=False),
    FeatureDef("feature.custom_roles", "Custom roles & permissions", "Business"),
    FeatureDef("feature.reports_advanced", "Advanced reports & scheduling", "Reports", built=False),
    FeatureDef("feature.recurring", "Recurring invoices & expenses", "Automation", built=False),
    FeatureDef("feature.manufacturing", "Manufacturing & stock journals", "Inventory", built=False),
    FeatureDef("feature.api_access", "API access", "Integration",
               "API keys and the public REST API, so other programs can read and create products, parties, invoices and receipts."),
    FeatureDef("feature.priority_support", "Priority support", "Support"),
    FeatureDef("feature.data_export", "Full data export", "Business", "Always available to the owner during expiry."),
]
FEATURE_KEYS = {f.key for f in FEATURES}
BUILT_FEATURES = [f for f in FEATURES if f.built]

LIMITS: dict[str, str] = {
    "limit.users": "Users",
    "limit.companies": "Companies",
    "limit.branches": "Branches per company",
    "limit.storage_mb": "Storage (MB)",
}
LIMIT_KEYS = set(LIMITS)
# Admin-granted extras added on top of the plan limit (kept separate so they are visible, auditable and survive plan changes).
BONUS_KEYS: dict[str, str] = {
    "bonus.users": "limit.users",
    "bonus.storage_mb": "limit.storage_mb",
}
ALL_KEYS = FEATURE_KEYS | LIMIT_KEYS | set(BONUS_KEYS)

# Features granted to every licence regardless of plan (cannot be switched off; required for the product to function).
BASELINE_FEATURES = {"feature.accounting", "feature.data_export", "feature.banking", "feature.inventory", "feature.barcode"}


def is_valid_key(key: str) -> bool:
    return key in ALL_KEYS


def is_limit(key: str) -> bool:
    """True for numeric entitlements (limits and bonuses); False for boolean feature flags."""
    return key in LIMIT_KEYS or key in BONUS_KEYS
