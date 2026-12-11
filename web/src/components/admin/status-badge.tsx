import { Badge } from "@/components/ui/layout";
import { titleCase } from "@/lib/format";

type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "brand";
export type BadgeKind =
  | "subscription" | "license" | "account" | "approval" | "access" | "license_type" | "plan_kind" | "plan_status" | "admin" | "access_level";

interface Entry { tone: Tone; label?: string }

/**
 * One mapping from every state the console shows to a tone, so the same state always looks the same everywhere:
 * success = in good standing, info = trial/not started, warning = needs attention, danger = blocked/ended, neutral = inactive.
 */
const MAP: Record<BadgeKind, Record<string, Entry>> = {
  subscription: {
    trial: { tone: "info" }, active: { tone: "success" }, free_approved: { tone: "success", label: "Free access" },
    pending_payment: { tone: "warning" }, pending_approval: { tone: "warning" }, grace_period: { tone: "warning", label: "Grace period" },
    expired: { tone: "danger" }, suspended: { tone: "danger" }, cancelled: { tone: "neutral" }, terminated: { tone: "danger" },
  },
  license: {
    active: { tone: "success" }, suspended: { tone: "danger" }, revoked: { tone: "danger" }, expired: { tone: "danger" },
    superseded: { tone: "neutral" },
  },
  account: {
    active: { tone: "success" }, pending_setup: { tone: "warning", label: "Setup incomplete" }, suspended: { tone: "danger" },
    terminated: { tone: "danger" }, closed: { tone: "neutral" },
  },
  approval: { pending: { tone: "warning", label: "Pending approval" }, approved: { tone: "success" }, rejected: { tone: "danger" } },
  access: {
    trial: { tone: "info" }, active: { tone: "success" }, free_approved: { tone: "success", label: "Free access" }, lifetime: { tone: "brand" },
    cancelled: { tone: "neutral" }, grace_period: { tone: "warning", label: "Grace period" }, expired: { tone: "danger" },
    suspended: { tone: "danger" }, terminated: { tone: "danger" }, rejected: { tone: "danger" }, pending_approval: { tone: "warning" },
    pending_payment: { tone: "warning" }, setup_incomplete: { tone: "warning" }, not_started: { tone: "info" }, none: { tone: "neutral", label: "No subscription" },
  },
  license_type: {
    trial: { tone: "info" }, paid: { tone: "success" }, free: { tone: "success" }, lifetime: { tone: "brand" },
    custom: { tone: "info" }, enterprise: { tone: "neutral" },
  },
  plan_kind: { trial: { tone: "info" }, free: { tone: "success" }, paid: { tone: "neutral" }, enterprise: { tone: "neutral" } },
  plan_status: { active: { tone: "success" }, draft: { tone: "warning" }, inactive: { tone: "neutral" } },
  admin: { active: { tone: "success" }, disabled: { tone: "neutral" } },
  access_level: {
    full: { tone: "success", label: "Full access" }, read_only: { tone: "warning", label: "Read-only" }, blocked: { tone: "danger", label: "Blocked" },
  },
};

export function StatusBadge({ kind, value, className, prefix }: { kind: BadgeKind; value: string | null | undefined; className?: string; prefix?: string }) {
  if (!value) return <span className="text-muted">—</span>;
  const e = MAP[kind][value];
  return <Badge tone={e?.tone ?? "neutral"} className={className}>{prefix ? `${prefix}: ` : ""}{e?.label ?? titleCase(value)}</Badge>;
}

/** Lifetime marker used beside expiry dates. */
export function LifetimeMark() {
  return <Badge tone="brand">Lifetime</Badge>;
}
