"use client";

import type { ReactNode } from "react";
import { DefList } from "@/components/ui/layout";
import { date, limit, megabytes, money } from "@/lib/format";
import type { PublicPlan } from "@/lib/types";
import type { Reference } from "./types";

type Saved = Record<string, unknown> | null | undefined;
const s = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

export function SummarySection({ title, onEdit, editLabel, children }: { title: string; onEdit?: () => void; editLabel?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {onEdit && (
          <button type="button" onClick={onEdit} aria-label={editLabel ?? `Edit ${title}`} className="rounded px-1 text-sm font-medium text-brand-700 hover:underline">
            Edit
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

export function BusinessSummary({ data, reference }: { data: Saved; reference: Reference | undefined }) {
  const state = reference?.states.find((x) => x.code === data?.state_code);
  const month = typeof data?.fy_start_month === "number" ? reference?.months[data.fy_start_month - 1] : null;
  const language = reference?.languages.find((l) => l.value === data?.language)?.label ?? s(data?.language);
  const address = [s(data?.address_line1), s(data?.address_line2), s(data?.city), s(data?.district)].filter(Boolean).join(", ");
  return (
    <DefList
      items={[
        { label: "Business name", value: s(data?.business_name) },
        { label: "Legal name", value: s(data?.legal_name) },
        { label: "Trade name", value: s(data?.trade_name) },
        { label: "Constitution", value: s(data?.business_type) },
        { label: "Industry", value: s(data?.industry) },
        { label: "Address", value: address || null },
        { label: "State and PIN", value: [state?.name ?? s(data?.state_code), s(data?.pin_code)].filter(Boolean).join(" – ") || null },
        { label: "Email", value: s(data?.business_email) },
        { label: "Phone", value: s(data?.business_phone) },
        { label: "Website", value: s(data?.website) },
        { label: "PAN", value: s(data?.pan) },
        { label: "Financial year starts", value: month ?? null },
        { label: "Currency", value: s(data?.base_currency) },
        { label: "Language", value: language },
        { label: "Time zone", value: s(data?.timezone) },
      ]}
    />
  );
}

export function GstSummary({ data, reference }: { data: Saved; reference: Reference | undefined }) {
  if (!data) return <p className="text-sm text-muted">Not completed yet.</p>;
  if (data.registered !== true) {
    return <p className="text-sm text-ink">Not registered under GST. You can add a registration later in Settings.</p>;
  }
  const regs = Array.isArray(data.registrations) ? (data.registrations as Record<string, unknown>[]) : [];
  return (
    <ul className="space-y-3">
      {regs.map((r, i) => {
        const type = reference?.registration_types.find((t) => t.value === r.registration_type)?.label ?? s(r.registration_type);
        const state = reference?.states.find((x) => x.code === r.state_code)?.name ?? s(r.state_code);
        const freq = reference?.filing_frequencies.find((f) => f.value === r.filing_frequency)?.label;
        return (
          <li key={i} className="rounded-md bg-canvas px-3 py-2.5">
            <p className="text-sm font-medium text-ink"><span className="num">{s(r.gstin)}</span> <span className="font-normal text-muted">· {type}</span></p>
            <p className="mt-0.5 text-xs text-muted">
              {[state, s(r.effective_from) ? `effective ${date(s(r.effective_from))}` : null, freq ? `files ${freq.toLowerCase()}` : null].filter(Boolean).join(" · ")}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

export function PreferencesSummary({ data }: { data: Saved }) {
  if (!data) return <p className="text-sm text-muted">Not completed yet.</p>;
  const sells = data.sells === "products" ? "Products" : data.sells === "services" ? "Services" : "Products and services";
  return (
    <p className="text-sm text-ink">Sells: <strong>{sells}</strong></p>
  );
}

export function PlanSummary({ data, plans }: { data: Saved; plans: PublicPlan[] | undefined }) {
  if (!data) return <p className="text-sm text-muted">Not completed yet.</p>;
  const plan = plans?.find((p) => p.id === data.plan_id);
  if (!plan) return <p className="text-sm text-ink">Plan selected.</p>;
  const annual = data.billing_interval === "annual" && !!plan.annual_price;
  const price = annual ? plan.annual_price : plan.monthly_price;
  const free = plan.kind === "trial" || plan.kind === "free";
  return (
    <div className="space-y-1 text-sm text-ink">
      <p><strong>{plan.name}</strong>{plan.tagline && <span className="text-muted"> · {plan.tagline}</span>}</p>
      <p className="text-ink-soft">
        {free ? "Free" : price ? <>List price <span className="num">{money(price, plan.currency)}</span> per {annual ? "year" : "month"}; your free trial starts first and no payment is taken here</> : "Pricing to be discussed with our team"}
        {" · "}Users {limit(plan.limits.users)} · Storage {megabytes(plan.limits.storage_mb)}
      </p>
    </div>
  );
}
