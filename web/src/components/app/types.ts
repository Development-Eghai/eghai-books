/** Response shapes for the client-application endpoints (mirrors backend/app/api/client/*.py and services/*). */
import type { LicenseInfo, Workspace } from "@/lib/types";

/** `GET /auth/me` -> workspace when the user belongs to businesses but none is selected yet. */
export interface InactiveWorkspace {
  active: null;
  tenants: Workspace["tenants"];
}

// ------------------------------------------------------------------------------------------------ dashboard
export interface ChecklistItem {
  key: string;
  title: string;
  description: string;
  status: "done" | "todo";
  href: string | null;
}

export interface DashboardAlert {
  level: "info" | "warning" | "error";
  code: string;
  message: string;
  action?: { label: string; href: string };
}

export interface DashboardData {
  company: { id: string; name: string } | null;
  counts: { users: number; companies: number; branches: number; gst_registrations: number; ledgers: number; voucher_types: number };
  /**
   * null when the role lacks `dashboard_financials:view`. Otherwise mirrors backend/app/services/dashboard.py::financial_summary.
   * Every amount is a STRING taken from the books; the browser only formats it.
   */
  financials:
    | { available: false; reason: string }
    | {
        available: true;
        /** false while the books are empty: show a prompt instead of a wall of zeros. */
        has_transactions: boolean;
        period: { label: string; from: string; to: string };
        sales: string; purchases: string; sales_this_month: string; purchases_this_month: string;
        receivables: string; payables: string; customer_advances: string; supplier_advances: string;
        overdue_receivables: string; overdue_documents: number;
        cash: string; bank: string;
        bank_accounts: { id: string; name: string; balance: import("@/lib/books/types").DrCr }[];
        gross_profit: string; net_profit: string;
        /** always true in this release: profit does not include stock valuation. */
        profit_before_stock_adjustment: boolean;
        gst_net_payable: string; gst_output_tax: string; gst_input_tax: string;
        stock_value: string;
        monthly: { month: string; sales: string; purchases: string }[];
        recent_invoices: import("@/lib/books/types").DocumentSummary[];
      }
    | null;
  financials_restricted: boolean;
  alerts: DashboardAlert[];
  checklist: ChecklistItem[];
  license: { state: string; access: string; plan_name: string | null; expires_at: string | null; days_remaining: number | null; is_lifetime: boolean };
}

// ------------------------------------------------------------------------------------------------ business profile
export interface CompanyProfile {
  id: string;
  name: string;
  legal_name: string | null;
  trade_name: string | null;
  business_type: string | null;
  pan: string | null;
  industry: string | null;
  description: string | null;
  country: string;
  state_code: string | null;
  state_name: string;
  district: string | null;
  city: string | null;
  address_line1: string | null;
  address_line2: string | null;
  pin_code: string | null;
  business_email: string | null;
  business_phone: string | null;
  website: string | null;
  fy_start_month: number;
  base_currency: string;
  language: string;
  timezone: string;
  gst_registered: boolean;
}

// ------------------------------------------------------------------------------------------------ reference data
export interface Reference {
  states: { code: string; name: string; short_code: string }[];
  constitutions: string[];
  industries: string[];
  registration_types: { value: string; label: string }[];
  filing_frequencies: { value: string; label: string }[];
  currencies: string[];
  languages: { value: string; label: string }[];
  timezones: string[];
  months: string[];
  countries: { code: string; name: string }[];
}

// ------------------------------------------------------------------------------------------------ GST
export interface GstRegistration {
  id: string;
  gstin: string | null;
  state_code: string;
  state_name: string;
  registration_type: string;
  registration_type_label: string | null;
  legal_name: string | null;
  trade_name: string | null;
  effective_from: string | null;
  filing_frequency: string | null;
  is_composition: boolean;
  is_default: boolean;
  status: "active" | "cancelled" | string;
  checksum_valid: boolean;
  verification: "format_and_checksum_only";
}

export interface GstList {
  items: GstRegistration[];
  gst_registered: boolean;
  notice: string;
}

export interface GstinCheck {
  valid: boolean;
  gstin: string;
  errors: string[];
  state_code: string | null;
  state_name: string | null;
  pan: string | null;
  entity_type: string | null;
  scope: "format_and_checksum_only";
  notice: string;
}

// ------------------------------------------------------------------------------------------------ users & roles
export interface Member {
  id: string;
  user_id: string;
  name: string;
  email: string;
  role: string;
  role_label: string;
  is_owner: boolean;
  status: "active" | "disabled" | string;
  last_login_at: string | null;
  joined_at: string;
}

export interface Invitation {
  id: string;
  email: string;
  name: string | null;
  role_label: string;
  expires_at: string;
  created_at: string;
}

export interface UsersResponse {
  members: Member[];
  invitations: Invitation[];
}

export interface RoleRow {
  key: string;
  id?: string;
  label: string;
  description: string | null;
  system: boolean;
  permissions: string[];
  members?: number;
}

export interface Catalogue {
  resources: { key: string; label: string }[];
  actions: string[];
}

// ------------------------------------------------------------------------------------------------ subscription
export interface SubscriptionData {
  entitlements: LicenseInfo;
  usage: NonNullable<LicenseInfo["usage"]>;
  plan: { code: string; name: string; monthly_price: string | null; annual_price: string | null; currency: string } | null;
  subscription: {
    status: string; billing_interval: string; source: string; approval_status: string; payment_status: string;
    starts_at: string; expires_at: string | null; renewal_at: string | null; grace_days: number; auto_renew: boolean; note: string | null;
  } | null;
  history: { plan: string; status: string; source: string; starts_at: string; expires_at: string | null; is_current: boolean }[];
  payments_available: boolean;
}

// ------------------------------------------------------------------------------------------------ audit
export interface AuditItem {
  id: number;
  at: string;
  actor: string | null;
  actor_type: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: Record<string, unknown> | null;
}
