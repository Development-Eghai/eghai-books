/** Shared API types. Shapes mirror backend/app (see services/workspace.py, services/licensing.py, api/public.py). */

export interface PublicPlan {
  id: string;
  code: string;
  name: string;
  tagline: string | null;
  description: string | null;
  kind: "trial" | "free" | "paid" | "enterprise";
  monthly_price: string | null; // null = not sold monthly / contact sales
  annual_price: string | null;
  currency: string;
  trial_days: number | null;
  gst_treatment: "exclusive" | "inclusive" | "exempt";
  gst_rate_percent: string;
  limits: { users: number | null; companies: number | null; branches: number | null; storage_mb: number | null }; // null = unlimited
  features: { key: string; label: string; group: string }[];
  display_order: number;
  is_featured: boolean;
  status: string;
}

export interface UserInfo {
  id: string;
  email: string;
  full_name: string;
  mobile: string | null;
  country: string;
  email_verified: boolean;
  totp_enabled: boolean;
  last_login_at: string | null;
}

export type OnboardingStep = "business" | "gst" | "preferences" | "plan" | "review";

export interface OnboardingState {
  status: "in_progress" | "provisioning" | "completed" | "failed";
  email_verified: boolean;
  current_step: OnboardingStep;
  completed_steps: string[];
  steps: Record<string, Record<string, unknown> | null>;
  ready_to_complete: boolean;
  tenant_id: string | null;
  last_error: string | null;
}

/** Derived access state computed by the SERVER (never by the frontend). */
export type LicenseState =
  | "trial" | "active" | "free_approved" | "lifetime" | "cancelled" | "grace_period" | "expired" | "suspended"
  | "terminated" | "rejected" | "pending_approval" | "pending_payment" | "setup_incomplete" | "not_started" | "none";

export interface LicenseInfo {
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
  license_type: "trial" | "paid" | "free" | "lifetime" | "custom" | "enterprise" | null;
  license_status: string | null;
  starts_at: string | null;
  expires_at: string | null; // null = lifetime / no expiry
  grace_ends_at: string | null;
  is_lifetime: boolean;
  days_remaining: number | null;
  features: Record<string, boolean>;
  limits: Record<string, number | null>; // null = unlimited
  usage?: { users_active: number; users_pending: number; users_total: number; companies: number; branches_max_per_company: number; storage_mb: number };
}

export interface CompanyInfo {
  id: string;
  name: string;
  is_primary: boolean;
  industry: string | null;
  city: string | null;
  state_code: string | null;
  base_currency: string;
  fy_start_month: number;
  gst_registered: boolean;
  timezone: string;
  language: string;
  /** Current company only: changes whenever the logo changes; null = no logo. */
  logo_version?: string | null;
}

/** URL of the current company's logo (versioned so a new upload shows at once), or null. */
export const logoUrl = (c: { logo_version?: string | null } | null | undefined) =>
  c?.logo_version ? `/api/v1/app/company/logo?v=${c.logo_version}` : null;

export interface Workspace {
  active: true | null;
  tenant: { id: string; client_code: string; name: string; status: string; approval_status: string; setup_status: string };
  role: { key: string; label: string; is_owner: boolean };
  permissions: string[];
  company: CompanyInfo | null;
  companies: CompanyInfo[];
  branches: { id: string; name: string; code: string | null; is_head_office: boolean; active: boolean }[];
  tenants: { id: string; name: string; client_code: string; role: string; active: boolean }[];
  license: LicenseInfo & { usage: NonNullable<LicenseInfo["usage"]> };
}

export interface Me {
  user: UserInfo;
  onboarding: OnboardingState | null;
  workspace: Workspace | null;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminInfo {
  id: string;
  email: string;
  full_name: string;
  role: string;
  role_label: string;
  permissions: string[];
  totp_enabled: boolean;
  requires_2fa_enrolment: boolean;
  last_login_at: string | null;
}
