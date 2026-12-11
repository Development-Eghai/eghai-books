/**
 * Types for the eGhai Books Admin console. They mirror the plain-dict responses of backend/app/api/admin/*
 * and backend/app/services/{admin_clients,licensing,subscriptions}.py. Money arrives as strings.
 */
import type { LicenseState } from "@/lib/types";

export type { LicenseState };

// ------------------------------------------------------------------ dashboard
export interface DashboardStats {
  clients: {
    registered: number; active: number; trial: number; paid: number; free_approved: number; grace: number; expired: number;
    suspended: number; pending_approval: number; lifetime: number; setup_incomplete: number;
  };
  new_registrations: { last_7_days: number; last_30_days: number };
  renewals_due_14_days: number;
  revenue: { available: boolean; reason: string };
}

// ------------------------------------------------------------------ clients
export interface ClientRow {
  id: string;
  client_code: string;
  business_name: string;
  owner_name: string;
  email: string;
  phone: string | null;
  gstin: string | null;
  registered_at: string;
  industry: string | null;
  plan: string | null;
  plan_code: string | null;
  subscription_status: string | null;
  license_status: string | null;
  license_type: string | null;
  license_key: string | null;
  expires_at: string | null;
  is_lifetime: boolean;
  access_state: LicenseState;
  access: "full" | "read_only" | "blocked";
  last_login_at: string | null;
  account_status: string;
  approval_status: string;
  setup_status: string;
}

export interface Access {
  tenant_id: string;
  state: LicenseState;
  access: "full" | "read_only" | "blocked";
  reason: string | null;
  tenant_status: string;
  subscription_id: string | null;
  subscription_status: string | null;
  plan_id: string | null;
  plan_code: string | null;
  plan_name: string | null;
  license_id: string | null;
  license_key: string | null;
  license_type: string | null;
  license_status: string | null;
  starts_at: string | null;
  expires_at: string | null;
  grace_ends_at: string | null;
  is_lifetime: boolean;
  days_remaining: number | null;
  features: Record<string, boolean>;
  limits: Record<string, number | null>; // effective limits (bonus included); null = unlimited
}

export interface Usage {
  users_active: number;
  users_pending: number;
  users_total: number;
  companies: number;
  branches_max_per_company: number;
  storage_mb: number;
}

export type EntValue = boolean | number | null;
export type EntValues = Record<string, EntValue>;

export interface ClientDetail {
  tenant: {
    id: string; client_code: string; name: string; status: string; approval_status: string; setup_status: string;
    industry: string | null; country: string | null; suspended_reason: string | null; created_at: string | null;
  };
  owner: { id: string; name: string; email: string; mobile: string | null; email_verified: boolean; last_login_at: string | null; totp_enabled: boolean };
  access: Access;
  usage: Usage;
  entitlements: EntValues;
  legal_entities: { id: string; legal_name: string; trade_name: string | null; constitution: string | null; pan: string | null }[];
  companies: { id: string; name: string; city: string | null; state_code: string | null; status: string; gst_registered: boolean; is_primary: boolean; base_currency: string }[];
  branches: { id: string; company_id: string; name: string; code: string | null; city: string | null; status: string }[];
  gst_registrations: { id: string; gstin: string; state_code: string | null; type: string | null; effective_from: string | null; filing_frequency: string | null; status: string; is_default: boolean }[];
  users: { id: string; name: string; email: string; role: string; status: string; is_owner: boolean; last_login_at: string | null }[];
  subscriptions: { id: string; plan: string; status: string; source: string; is_current: boolean; billing_interval: string; payment_status: string; starts_at: string | null; expires_at: string | null; ended_at: string | null; note: string | null }[];
  licenses: { id: string; license_key: string; type: string; status: string; plan: string | null; starts_at: string | null; expires_at: string | null; reason: string | null }[];
  grants: { id: string; admin: string; duration: string; lifetime: boolean; starts_at: string | null; expires_at: string | null; reason: string; created_at: string | null }[];
  events: { id: number; type: string; from: string | null; to: string | null; actor_type: string; payload: Record<string, unknown> | null; at: string | null }[];
  notes: { id: string; admin: string; note: string; created_at: string | null }[];
  login_activity: { user: string; at: string | null; ip: string | null; user_agent: string | null; revoked: boolean }[];
  audit: AuditEntry[];
}

// ------------------------------------------------------------------ plans / catalogue
export interface CatalogueFeature { key: string; label: string; group: string }
export interface Catalogue { features: CatalogueFeature[]; limits: Record<string, string> }

export interface AdminPlan {
  id: string;
  code: string;
  name: string;
  tagline: string | null;
  description: string | null;
  kind: "trial" | "free" | "paid" | "enterprise";
  monthly_price: string | null;
  annual_price: string | null;
  currency: string;
  trial_days: number | null;
  gst_treatment: "exclusive" | "inclusive" | "exempt";
  gst_rate_percent: string;
  limits: { users: number | null; companies: number | null; branches: number | null; storage_mb: number | null };
  features: { key: string; label: string; group: string }[];
  feature_keys: string[];
  display_order: number;
  is_featured: boolean;
  status: "draft" | "active" | "inactive";
  subscribers: number;
}

export interface PlansResponse { plans: AdminPlan[]; catalogue: Catalogue }

/** Body of POST/PATCH /admin/plans (PlanIn). PATCH replaces every field, so always send the whole thing. */
export interface PlanBody {
  code?: string;
  name: string;
  tagline: string | null;
  description: string | null;
  kind: string;
  monthly_price: string | null;
  annual_price: string | null;
  currency: string;
  trial_days: number | null;
  gst_treatment: string;
  gst_rate_percent: string;
  max_users: number | null;
  max_companies: number | null;
  max_branches: number | null;
  storage_mb: number | null;
  display_order: number;
  status: string;
  is_featured: boolean;
  features: string[];
}

// ------------------------------------------------------------------ licences
export interface LicenseRow {
  id: string;
  license_key: string;
  tenant_id: string;
  client_code: string;
  client: string;
  plan: string | null;
  type: string;
  status: string;
  starts_at: string | null;
  expires_at: string | null;
  is_lifetime: boolean;
  reason: string | null;
}

// ------------------------------------------------------------------ audit
export interface AuditEntry {
  id: number;
  at: string | null;
  actor: string | null;
  actor_type: string;
  action: string;
  entity_type: string | null;
  summary: Record<string, unknown> | null;
}

export interface AuditRow extends AuditEntry {
  chain: string;
  tenant_id: string | null;
  entity_id: string | null;
  ip: string | null;
  hash: string;
}

export interface AuditVerify {
  ok: boolean;
  chains: number;
  records: number;
  failures: { chain: string; first_bad_id: number | null; reason: string }[];
}

// ------------------------------------------------------------------ staff / settings
export interface StaffUser {
  id: string; email: string; full_name: string; role: string; role_label: string; status: string; totp_enabled: boolean;
  last_login_at: string | null; requires_2fa_enrolment: boolean; permissions: string[];
}
export interface StaffResponse { items: StaffUser[]; roles: Record<string, string> }

export interface PlatformSettings {
  expiry_policy: "read_only" | "block_all";
  require_account_approval: boolean;
  default_trial_days: number;
  default_grace_days: number;
  retention_days_after_closure: number;
}

/** Subscription / licence response of the admin subscription endpoints. */
export interface SubscriptionResult {
  subscription: { id: string; status: string; source: string; starts_at: string | null; expires_at: string | null };
  license: { id: string; license_key: string; type: string; status: string; starts_at: string | null; expires_at: string | null };
  grant_id?: string;
  access: Access;
}
