"""Client-side RBAC catalogue. A permission is "<resource>:<action>". System roles are defined here (ADR-4);
tenants can build custom roles out of the same catalogue."""
from __future__ import annotations

ACTIONS = ["view", "create", "edit", "approve", "cancel", "delete_draft", "export", "print", "manage"]

RESOURCES: dict[str, str] = {
    "dashboard": "Dashboard",
    "dashboard_financials": "Financial figures on the dashboard (profit, balances, receivables)",
    "company": "Business profile",
    "gst_settings": "GST configuration",
    "users": "Users",
    "roles": "Roles and permissions",
    "subscription": "Subscription and licence",
    "billing": "Billing and payments for the subscription",
    "support": "Support tickets",
    "audit": "Audit trail",
    "customer": "Customers",
    "supplier": "Suppliers",
    "ledger": "Ledgers and chart of accounts",
    "voucher": "Accounting vouchers",
    "banking": "Banking and reconciliation",
    "expense": "Expenses",
    "sales_invoice": "Sales invoices",
    "quotation": "Quotations and estimates",
    "sales_order": "Sales orders",
    "credit_note": "Credit notes and sales returns",
    "receipt": "Receipts",
    "purchase_bill": "Purchase bills",
    "purchase_order": "Purchase orders",
    "debit_note": "Debit notes and purchase returns",
    "payment": "Supplier payments",
    "product": "Products",
    "stock": "Stock adjustments and opening stock",
    "warehouse": "Warehouses",
    "barcode": "Barcode management",
    "serial": "Serial numbers and warranty",
    "gst_report": "GST reports",
    "report_financial": "Financial reports (P&L, balance sheet, trial balance)",
    "report_sales": "Sales reports",
    "report_purchase": "Purchase reports",
    "report_stock": "Stock reports",
    "voucher_settings": "Voucher numbering and accounting settings",
    "recycle_bin": "Recycle bin (restore deleted records; manage = delete them for good)",
}
ALL_PERMISSIONS = {f"{r}:{a}" for r in RESOURCES for a in ACTIONS}
# Areas of the catalogue that no screen implements. They stay valid (old custom roles may hold them) but are never offered.
HIDDEN_RESOURCES = {"sales_order", "purchase_order", "warehouse", "barcode", "serial", "support"}


def visible_resources() -> dict[str, str]:
    return {k: v for k, v in RESOURCES.items() if k not in HIDDEN_RESOURCES}


def _p(resources: str, actions: str) -> set[str]:
    acts = ACTIONS if actions == "*" else actions.split(",")
    return {f"{r}:{a}" for r in resources.split(",") for a in acts}


_VIEW_ALL_EXCEPT_ADMIN = {
    f"{r}:{a}" for r in RESOURCES for a in ("view", "export", "print")
    if r not in {"billing", "roles"}
}
_REPORTS = "gst_report,report_financial,report_sales,report_purchase,report_stock"

SYSTEM_ROLES: dict[str, dict] = {
    "owner": {"label": "Owner", "description": "Full access, including billing and account closure.", "perms": {"*"}},
    "administrator": {
        "label": "Administrator",
        "description": "Manages the business, users and settings. Cannot manage billing.",
        "perms": ALL_PERMISSIONS - _p("billing", "*"),
    },
    "accountant": {
        "label": "Accountant",
        "description": "Accounting, banking, GST and all reports.",
        "perms": (
            _p("dashboard,dashboard_financials", "view")
            | _p("ledger,voucher,banking,expense,customer,supplier", "view,create,edit,export,print")
            | _p("voucher", "approve,cancel,delete_draft")
            | _p("expense", "cancel")
            | _p("sales_invoice,credit_note,receipt,purchase_bill,debit_note,payment", "view,create,edit,cancel,export,print")
            | _p(_REPORTS, "view,export,print")
            | _p("gst_settings,voucher_settings,company", "view,edit")
            | _p("product,stock", "view")
            | _p("recycle_bin", "view")
        ),
    },
    "manager": {
        "label": "Manager",
        "description": "Operates sales, purchase and stock; approves transactions; views reports.",
        "perms": (
            _VIEW_ALL_EXCEPT_ADMIN
            | _p("dashboard_financials", "view")
            | _p("sales_invoice,quotation,sales_order,credit_note,receipt,purchase_bill,purchase_order,debit_note,payment,customer,supplier,product,stock", "create,edit,approve,cancel")
        ),
    },
    "salesperson": {
        "label": "Salesperson",
        "description": "Creates quotations, orders and invoices. Cannot see financial reports or profit.",
        "perms": (
            _p("dashboard", "view")
            | _p("customer", "view,create,edit")
            | _p("sales_invoice,quotation,sales_order,receipt,credit_note", "view,create,print")
            | _p("quotation", "edit")
            | _p("product,stock,barcode", "view")
            | _p("report_sales", "view")
        ),
    },
    "purchase_manager": {
        "label": "Purchase Manager",
        "description": "Manages suppliers, purchase orders, bills and supplier payments.",
        "perms": (
            _p("dashboard", "view")
            | _p("supplier", "view,create,edit")
            | _p("purchase_bill,purchase_order,debit_note,payment", "view,create,edit,cancel,print,export")
            | _p("product,stock", "view")
            | _p("report_purchase", "view,export")
        ),
    },
    "inventory_manager": {
        "label": "Inventory Manager",
        "description": "Manages products and stock. Cannot change accounting settings.",
        "perms": (
            _p("dashboard", "view")
            | _p("product,stock,warehouse,barcode,serial", "view,create,edit,approve,export,print")
            | _p("stock", "cancel")
            | _p("report_stock", "view,export,print")
            | _p("recycle_bin", "view")
        ),
    },
    "auditor": {
        "label": "Auditor",
        "description": "Read-only access to books, reports and the audit trail.",
        "perms": _VIEW_ALL_EXCEPT_ADMIN | _p("dashboard_financials,audit", "view") | _p("audit", "export"),
    },
}


def system_role_permissions(role: str) -> frozenset[str]:
    spec = SYSTEM_ROLES.get(role)
    if not spec:
        return frozenset()
    perms = spec["perms"]
    return frozenset(ALL_PERMISSIONS if "*" in perms else perms)


def has_permission(granted: frozenset[str] | set[str], needed: str) -> bool:
    if "*" in granted or needed in granted:
        return True
    resource = needed.split(":")[0]
    return f"{resource}:manage" in granted


def validate_permission_codes(codes: list[str]) -> list[str]:
    return [c for c in codes if c not in ALL_PERMISSIONS]


# ---------------------------------------------------------------- admin (eGhai staff) roles
ADMIN_PERMISSIONS = [
    "clients.read", "clients.write", "clients.approve", "clients.suspend", "clients.reset_password",
    "subscriptions.read", "subscriptions.manage", "subscriptions.grant_free", "subscriptions.grant_lifetime",
    "plans.read", "plans.manage", "licenses.read", "licenses.manage",
    "payments.read", "payments.manage", "payments.refund",
    "support.read", "support.manage", "audit.read", "analytics.read", "admins.manage", "settings.manage",
]
ADMIN_ROLES: dict[str, dict] = {
    "super_admin": {"label": "Super Admin", "perms": {"*"}},
    "admin": {
        "label": "Admin",
        "perms": {
            "clients.read", "clients.write", "clients.approve", "clients.suspend", "clients.reset_password",
            "subscriptions.read", "subscriptions.manage", "subscriptions.grant_free",
            "plans.read", "plans.manage", "licenses.read", "licenses.manage", "payments.read",
            "support.read", "support.manage", "audit.read", "analytics.read",
        },
    },
    "finance_admin": {
        "label": "Finance Admin",
        "perms": {
            "clients.read", "subscriptions.read", "plans.read", "licenses.read", "payments.read", "payments.manage",
            "payments.refund", "analytics.read",
        },
    },
    "support_admin": {
        "label": "Support Admin",
        "perms": {
            "clients.read", "clients.reset_password", "subscriptions.read", "licenses.read", "support.read",
            "support.manage",
        },
    },
    "sales_ops": {
        "label": "Sales / Admin Operations",
        "perms": {"clients.read", "clients.approve", "subscriptions.read", "plans.read", "analytics.read"},
    },
    "auditor": {
        "label": "Read-only Auditor",
        "perms": {
            "clients.read", "subscriptions.read", "plans.read", "licenses.read", "payments.read", "support.read",
            "audit.read", "analytics.read",
        },
    },
}


def admin_has(role: str, permission: str) -> bool:
    spec = ADMIN_ROLES.get(role)
    if not spec:
        return False
    return "*" in spec["perms"] or permission in spec["perms"]


def admin_permissions(role: str) -> list[str]:
    spec = ADMIN_ROLES.get(role)
    if not spec:
        return []
    return list(ADMIN_PERMISSIONS) if "*" in spec["perms"] else sorted(spec["perms"])
