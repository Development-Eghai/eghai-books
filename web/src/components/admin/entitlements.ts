/** Helpers for entitlement maps (feature.* booleans, limit.* numbers/null=unlimited, bonus.* numbers). Mirrors backend/app/domain/features.py. */
import type { AdminPlan, Catalogue, ClientDetail, EntValue, EntValues } from "./types";

/** Features granted to every licence; they cannot be switched off (features.BASELINE_FEATURES). */
export const BASELINE_FEATURES = new Set(["feature.accounting", "feature.data_export"]);

export const LIMIT_KEYS = ["limit.users", "limit.companies", "limit.branches", "limit.storage_mb"] as const;
export const BONUS_KEYS = ["bonus.users", "bonus.storage_mb"] as const;

export const LIMIT_LABELS: Record<string, string> = {
  "limit.users": "Users",
  "limit.companies": "Companies",
  "limit.branches": "Branches per company",
  "limit.storage_mb": "Storage (MB)",
  "bonus.users": "Bonus users (added on top of the limit)",
  "bonus.storage_mb": "Bonus storage in MB (added on top of the limit)",
};

export function limitLabel(key: string, catalogue?: Catalogue): string {
  return catalogue?.limits[key] ?? LIMIT_LABELS[key] ?? key;
}

/** Full entitlement map a plan gives a new licence. */
export function planEntitlements(plan: AdminPlan | undefined, catalogue: Catalogue): EntValues {
  const out: EntValues = {};
  const enabled = new Set(plan?.feature_keys ?? []);
  for (const f of catalogue.features) out[f.key] = enabled.has(f.key) || BASELINE_FEATURES.has(f.key);
  out["limit.users"] = plan ? plan.limits.users : 1;
  out["limit.companies"] = plan ? plan.limits.companies : 1;
  out["limit.branches"] = plan ? plan.limits.branches : 1;
  out["limit.storage_mb"] = plan ? plan.limits.storage_mb : 1024;
  return out;
}

/** The licence's current entitlements, for the "modify limits & features" editor. Absent limits mean "not entitled" (0). */
export function currentEntitlements(detail: ClientDetail, catalogue: Catalogue): EntValues {
  const out: EntValues = {};
  for (const f of catalogue.features) out[f.key] = BASELINE_FEATURES.has(f.key) || !!detail.access.features[f.key];
  for (const k of LIMIT_KEYS) {
    const raw = detail.entitlements[k];
    out[k] = raw === undefined ? 0 : (raw as number | null);
  }
  for (const k of BONUS_KEYS) {
    const raw = detail.entitlements[k];
    out[k] = typeof raw === "number" ? raw : 0;
  }
  return out;
}

/** Only the keys whose value differs from `base` (what the API's `changes` / override maps should carry). */
export function diffEntitlements(base: EntValues, next: EntValues): EntValues {
  const out: EntValues = {};
  for (const [k, v] of Object.entries(next)) {
    if (!sameValue(base[k], v)) out[k] = v as EntValue;
  }
  return out;
}

function sameValue(a: EntValue | undefined, b: EntValue | undefined): boolean {
  if (a === undefined) return b === undefined || b === false || b === 0;
  return a === b;
}

/** Full map for the API: booleans for features and number/null for limits. Bonus keys are only sent when > 0. */
export function fullEntitlementsPayload(values: EntValues): EntValues {
  const out: EntValues = {};
  for (const [k, v] of Object.entries(values)) {
    if (k.startsWith("bonus.") && !v) continue;
    out[k] = v;
  }
  return out;
}
