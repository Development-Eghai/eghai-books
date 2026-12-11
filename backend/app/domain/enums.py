"""String enumerations shared by models (CHECK constraints), schemas and services."""
from __future__ import annotations

PRODUCT_CODE = "books"

TENANT_STATUSES = ("pending_setup", "active", "suspended", "terminated", "closed")
APPROVAL_STATUSES = ("pending", "approved", "rejected")
SETUP_STATUSES = ("pending", "provisioning", "ready", "failed")

SUBSCRIPTION_STATUSES = (
    "trial", "active", "pending_payment", "pending_approval", "free_approved", "grace_period",
    "expired", "suspended", "cancelled", "terminated",
)
# Statuses in which the subscription *grants* access if dates are valid.
ACCESS_GRANTING_STATUSES = ("trial", "active", "free_approved", "grace_period")
BILLING_INTERVALS = ("none", "monthly", "annual", "lifetime")
SUBSCRIPTION_SOURCES = ("self_serve", "admin_grant", "payment", "offline_payment", "admin_manual")
PAYMENT_STATUSES = ("none", "pending", "paid", "failed", "refunded", "waived")

LICENSE_TYPES = ("trial", "paid", "free", "lifetime", "custom", "enterprise")
LICENSE_STATUSES = ("active", "suspended", "revoked", "expired", "superseded")

PLAN_KINDS = ("trial", "free", "paid", "enterprise")
PLAN_STATUSES = ("draft", "active", "inactive")
GST_TREATMENTS = ("exclusive", "inclusive", "exempt")

SYSTEM_ROLE_KEYS = (
    "owner", "administrator", "accountant", "manager", "salesperson", "purchase_manager", "inventory_manager",
    "auditor",
)
MEMBER_STATUSES = ("active", "invited", "disabled")
INVITATION_STATUSES = ("pending", "accepted", "revoked", "expired")

ADMIN_ROLE_KEYS = ("super_admin", "admin", "finance_admin", "support_admin", "sales_ops", "auditor")

GRANT_DURATIONS = ("d7", "d30", "d90", "m6", "y1", "lifetime", "custom")

# Subscription lifecycle events
EVT_CREATED = "created"
EVT_GRANTED = "free_access_granted"
EVT_EXTENDED = "extended"
EVT_PLAN_CHANGED = "plan_changed"
EVT_STATUS_CHANGED = "status_changed"
EVT_LIMITS_CHANGED = "limits_changed"
EVT_EXPIRED = "expired"
EVT_GRACE = "grace_started"
EVT_RENEWED = "renewed"
