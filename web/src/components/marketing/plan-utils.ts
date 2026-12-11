import type { PublicPlan } from "@/lib/types";
import { money } from "@/lib/format";

export type Interval = "monthly" | "annual";

/** Whole paise from a price string, or null. Used only to display a saving; never to bill anything. */
function paise(v: string | null): number | null {
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function isFreeKind(plan: PublicPlan): boolean {
  return plan.kind === "trial" || plan.kind === "free";
}

/** The price to show for the selected interval, falling back to the other interval when only one is sold. */
export function priceFor(plan: PublicPlan, interval: Interval): { label: string; suffix: string; note?: string } {
  const wanted = interval === "monthly" ? plan.monthly_price : plan.annual_price;
  const other = interval === "monthly" ? plan.annual_price : plan.monthly_price;
  if (wanted !== null && wanted !== "") {
    return { label: money(wanted, plan.currency), suffix: interval === "monthly" ? "per month" : "per year" };
  }
  if (other !== null && other !== "") {
    return {
      label: money(other, plan.currency),
      suffix: interval === "monthly" ? "per year" : "per month",
      note: interval === "monthly" ? "Sold with annual billing only" : "Sold with monthly billing only",
    };
  }
  if (isFreeKind(plan)) return { label: "Free", suffix: plan.trial_days ? `for ${plan.trial_days} days` : "" };
  return { label: "Contact us", suffix: "" };
}

/** Annual saving versus twelve months at the monthly price, only when both prices exist and annual is cheaper. */
export function annualSaving(plan: PublicPlan): { amount: string; percent: number } | null {
  const m = paise(plan.monthly_price);
  const a = paise(plan.annual_price);
  if (m === null || a === null || m <= 0) return null;
  const diff = m * 12 - a;
  if (diff <= 0) return null;
  return { amount: money((diff / 100).toFixed(2), plan.currency), percent: Math.round((diff / (m * 12)) * 100) };
}

export function hasAnyPrice(plan: PublicPlan): boolean {
  return Boolean(plan.monthly_price) || Boolean(plan.annual_price);
}

/** Enterprise or any non-free plan without a published price is sold through a conversation. */
export function isContactPlan(plan: PublicPlan): boolean {
  return plan.kind === "enterprise" || (!hasAnyPrice(plan) && !isFreeKind(plan));
}

export function ctaFor(plan: PublicPlan): { href: string; label: string } {
  if (isContactPlan(plan)) return { href: "/contact?topic=enterprise", label: "Contact us" };
  if (plan.trial_days || isFreeKind(plan)) return { href: "/register", label: "Start Free Trial" };
  return { href: "/contact?topic=pricing", label: "Contact us to subscribe" };
}

function pct(rate: string): string {
  const n = Number(rate);
  return Number.isFinite(n) ? `${n % 1 === 0 ? n.toFixed(0) : n.toString()}%` : rate;
}

/** Short GST note for a plan card. */
export function gstNote(plan: PublicPlan): string {
  const quoted = hasAnyPrice(plan) ? "" : " on the quoted price";
  if (plan.gst_treatment === "exclusive") return `+ GST (${pct(plan.gst_rate_percent)})${quoted}`;
  if (plan.gst_treatment === "inclusive") return `Inclusive of GST (${pct(plan.gst_rate_percent)})${quoted}`;
  return "GST not applicable";
}
