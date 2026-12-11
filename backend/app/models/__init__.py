"""Import every model module so `Base.metadata` is complete (used by Alembic and tests)."""
from app.models.base import Base  # noqa: F401
from app.models.identity import (  # noqa: F401
    AdminSession, AdminUser, AuthEvent, EmailVerification, PasswordResetToken, User, UserSession,
)
from app.models.tenancy import (  # noqa: F401
    ApiIdempotency, ApiKey, Branch, Company, CompanyLogo, CompanySetting, CompanyUser, CompanyUserBranch, GstRegistration, LegalEntity, RefState, Role,
    RolePermission, Tenant, TenantMember, UserInvitation,
)
from app.models.subscriptions import (  # noqa: F401
    AdminGrant, License, LicenseEntitlement, Plan, PlanFeature, Subscription, SubscriptionEvent,
)
from app.models.accounting import AccountGroup, FinancialYear, Ledger, StockGroup, Unit, VoucherType  # noqa: F401
from app.models.books import (  # noqa: F401
    BankClearing, Invoice, InvoiceLine, Item, JournalLine, Party, PaymentAllocation, Quotation, QuotationLine, RecycleBinEntry, StockAdjustment, StockMovement, Voucher, VoucherCounter,
)
from app.models.ops import (  # noqa: F401
    AdminNote, AuditLog, ContactMessage, EmailOutbox, EmailTemplate, OnboardingDraft, SystemSetting,
)
