"use client";

import clsx from "clsx";
import { Check } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RadioGroup } from "@/components/ui/form";
import { Alert, Badge, EmptyState, Skeleton } from "@/components/ui/layout";
import { ApiError, useApi } from "@/lib/api";
import { limit, megabytes, money } from "@/lib/format";
import type { PublicPlan } from "@/lib/types";
import { StepAlert, StepFooter, StepHeading } from "./common";
import type { Wizard } from "./use-onboarding";

type Interval = "monthly" | "annual";

function pct(rate: string): string {
  return rate.replace(/\.?0+$/, "");
}

function PriceBlock({ plan, interval }: { plan: PublicPlan; interval: Interval }) {
  const price = interval === "annual" && plan.annual_price ? plan.annual_price : plan.monthly_price;
  const per = interval === "annual" && plan.annual_price ? "/year" : "/month";
  if (plan.kind === "trial" || plan.kind === "free") {
    return <span className="block font-display text-2xl font-semibold text-ink">Free</span>;
  }
  if (!price) {
    return <span className="block text-sm font-medium text-ink">Pricing on request</span>;
  }
  const gst = plan.gst_treatment === "exclusive" ? `plus ${pct(plan.gst_rate_percent)}% GST` : plan.gst_treatment === "inclusive" ? "inclusive of GST" : null;
  return (
    <span className="block">
      <span className="num block font-display text-2xl font-semibold text-ink">
        {money(price, plan.currency)}<span className="text-sm font-normal text-muted">{per}</span>
      </span>
      {gst && <span className="block text-xs text-muted">{gst}</span>}
    </span>
  );
}

function trialLine(plan: PublicPlan): string {
  const days = plan.trial_days;
  if (plan.kind === "free") return "Free plan";
  if (plan.kind === "trial") return days ? `${days}-day free trial` : "Free trial";
  const hasPrice = !!(plan.monthly_price || plan.annual_price);
  if (!hasPrice) return "Start a trial — our team can discuss pricing";
  return days ? `Starts with a ${days}-day free trial` : "Starts with a free trial";
}

function PlanCard({
  plan, interval, selected, onSelect, disabled,
}: { plan: PublicPlan; interval: Interval; selected: boolean; onSelect: () => void; disabled: boolean }) {
  const id = `plan-${plan.id}`;
  return (
    <div
      className={clsx(
        "relative flex flex-col rounded-lg border bg-white transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-500",
        selected ? "border-brand-600 ring-2 ring-brand-200" : "border-line hover:border-brand-300",
        disabled && "opacity-70",
      )}
    >
      <label htmlFor={id} className={clsx("flex flex-1 flex-col p-4 pb-3", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
        <input
          id={id} type="radio" name="plan" checked={selected} onChange={onSelect} disabled={disabled}
          className="sr-only" aria-describedby={`${id}-desc`}
        />
        <span className="flex items-start justify-between gap-2">
          <span>
            <span className="block text-base font-semibold text-ink">{plan.name}</span>
            {plan.tagline && <span className="mt-0.5 block text-xs text-muted">{plan.tagline}</span>}
          </span>
          <span className={clsx("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border", selected ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white")} aria-hidden="true">
            {selected && <Check className="h-3.5 w-3.5" />}
          </span>
        </span>
        {plan.is_featured && <span className="mt-2 block"><Badge tone="success">Featured</Badge></span>}
        <span className="mt-3 block"><PriceBlock plan={plan} interval={interval} /></span>
        <span id={`${id}-desc`} className="mt-1 block text-xs font-medium text-brand-700">{trialLine(plan)}</span>
        <span className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line-soft pt-3 text-xs">
          <Limit label="Users" value={limit(plan.limits.users)} />
          <Limit label="Storage" value={megabytes(plan.limits.storage_mb)} />
        </span>
      </label>

      <div className="px-4 pb-4 text-xs">
        <details>
          <summary className="cursor-pointer font-medium text-ink-soft">Included features ({plan.features.length})</summary>
          <ul className="mt-2 space-y-1">
            {plan.features.map((f) => (
              <li key={f.key} className="flex items-start gap-1.5 text-ink-soft"><Check className="mt-0.5 h-3 w-3 shrink-0 text-brand-600" aria-hidden="true" />{f.label}</li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}

function Limit({ label, value }: { label: string; value: string }) {
  return (
    <span className="block">
      <span className="block text-muted">{label}</span>
      <span className="num block font-medium text-ink">{value}</span>
    </span>
  );
}

export function StepPlan({ wiz }: { wiz: Wizard }) {
  const { data, error, isLoading, mutate } = useApi<{ plans: PublicPlan[] }>("/public/plans");
  return (
    <div>
      <StepHeading title="Choose your starting plan" focus={wiz.navigated} description="Pick the plan that fits how you work. You can change it later." />
      {isLoading && (
        <div className="grid gap-4 md:grid-cols-2" aria-busy="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72" />)}</div>
      )}
      {error && !data && (
        <Alert tone="danger" title="We could not load the plans" actions={<Button size="sm" variant="secondary" onClick={() => void mutate()}>Try again</Button>}>
          Check your connection and try again. Your progress so far is saved.
        </Alert>
      )}
      {data && data.plans.length === 0 && <EmptyState title="No plans are available right now" description="Please try again in a little while or contact us." />}
      {data && data.plans.length > 0 && <PlanForm wiz={wiz} plans={data.plans} />}
    </div>
  );
}

function PlanForm({ wiz, plans }: { wiz: Wizard; plans: PublicPlan[] }) {
  const saved = wiz.onboarding?.steps.plan;
  const savedId = typeof saved?.plan_id === "string" ? saved.plan_id : null;
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (savedId && plans.some((p) => p.id === savedId)) return savedId;
    return (plans.find((p) => p.code === "free-trial") ?? plans[0]).id;
  });
  const [interval, setBilling] = useState<Interval>(saved?.billing_interval === "annual" ? "annual" : "monthly");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasAnnual = plans.some((p) => !!p.annual_price);
  const selected = plans.find((p) => p.id === selectedId) ?? plans[0];

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await wiz.save("plan", {
        plan_id: selected.id,
        billing_interval: interval === "annual" && selected.annual_price ? "annual" : "monthly",
      });
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.plan_id ?? err.message) : "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const isPaid = selected.kind === "paid" || selected.kind === "enterprise";
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <StepAlert message={error} />
      <Alert tone="info">
        Your free trial starts now with this plan&apos;s features. Paid plans are arranged with the eGhai team - no payment is taken here.
      </Alert>

      {hasAnnual && (
        <RadioGroup<Interval>
          name="billing-interval" label="Show prices" value={interval} onChange={setBilling}
          options={[{ value: "monthly", label: "Monthly" }, { value: "annual", label: "Annual" }]}
        />
      )}

      <div role="radiogroup" aria-label="Plans" className="grid gap-4 md:grid-cols-2">
        {plans.map((p) => (
          <PlanCard
            key={p.id} plan={p} interval={interval} selected={p.id === selected.id} onSelect={() => setSelectedId(p.id)}
            disabled={saving}
          />
        ))}
      </div>

      <p aria-live="polite" className="text-sm text-ink-soft">
        You selected <strong className="text-ink">{selected.name}</strong>.{" "}
        {isPaid ? "Your trial starts when you create your workspace." : selected.kind === "trial" ? "Your free trial starts when you create your workspace." : "It starts when you create your workspace."}
      </p>

      <StepFooter onBack={wiz.back} saving={saving} submitLabel={saving ? "Saving…" : "Continue"} />
    </form>
  );
}
