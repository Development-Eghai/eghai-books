"use client";

import clsx from "clsx";
import Link from "next/link";
import { ArrowRight, Building2, Check, GitBranch, HardDrive, Sparkles, Users } from "lucide-react";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, Skeleton } from "@/components/ui/layout";
import { limit, megabytes } from "@/lib/format";
import type { PublicPlan } from "@/lib/types";
import { annualSaving, ctaFor, gstNote, priceFor, type Interval } from "./plan-utils";
import { usePlans } from "./use-plans";

/** Live pricing for the home page. Every name, price, limit and feature comes from the API; failures degrade to links. */
export function PricingTeaser() {
  const { plans, error, isLoading, retry } = usePlans();
  const [interval, setPeriod] = useState<Interval>("monthly");

  if (isLoading) {
    return (
      <div role="status" aria-live="polite">
        <span className="sr-only">Loading plans…</span>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-96 rounded-2xl" />)}
        </div>
      </div>
    );
  }

  if (error || !plans || plans.length === 0) {
    return (
      <Alert
        tone={error ? "warning" : "info"}
        title={error ? "Plans could not be loaded just now" : "Plans are not published right now"}
        actions={error ? <Button size="sm" variant="secondary" onClick={retry}>Try again</Button> : undefined}
      >
        See the <Link href="/pricing" className="font-medium underline underline-offset-4">pricing page</Link> or <Link href="/contact?topic=pricing" className="font-medium underline underline-offset-4">ask us about pricing</Link>.
      </Alert>
    );
  }

  const trials = plans.filter((p) => p.kind === "trial");
  const sold = plans.filter((p) => p.kind !== "trial");
  const bestSaving = Math.max(0, ...sold.map((p) => annualSaving(p)?.percent ?? 0));

  return (
    <div>
      <div className="flex justify-center">
        <div role="radiogroup" aria-label="Billing period" className="inline-flex rounded-full border border-line bg-white p-1 shadow-sm">
          {(["monthly", "annual"] as Interval[]).map((iv) => (
            <button
              key={iv} type="button" role="radio" aria-checked={interval === iv} onClick={() => setPeriod(iv)}
              className={clsx("flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition",
                interval === iv ? "bg-brand-600 text-white shadow-sm" : "text-ink-soft hover:text-ink")}
            >
              {iv === "monthly" ? "Monthly" : "Yearly"}
              {iv === "annual" && bestSaving > 0 && (
                <span className={clsx("rounded-full px-2 py-0.5 text-[11px] font-semibold", interval === iv ? "bg-white/20 text-white" : "bg-gold-200 text-brand-900")}>
                  Save up to {bestSaving}%
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {trials.map((t) => (
        <div key={t.id} className="mx-auto mt-8 flex max-w-4xl flex-col items-start gap-4 rounded-2xl border border-dashed border-brand-300 bg-white/80 p-5 sm:flex-row sm:items-center">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gold-200 text-brand-800"><Sparkles className="h-5 w-5" aria-hidden="true" /></span>
          <div className="flex-1">
            <p className="font-display text-base font-semibold text-ink">
              {t.name}{t.trial_days ? `: ${t.trial_days} days free` : ""}
            </p>
            <p className="num text-sm text-ink-soft">
              {t.tagline ? `${t.tagline}. ` : ""}{limit(t.limits.users)} users, {limit(t.limits.companies)} {t.limits.companies === 1 ? "company" : "companies"}, {megabytes(t.limits.storage_mb)} storage.
            </p>
          </div>
          <ButtonLink href="/register">Start Free Trial</ButtonLink>
        </div>
      ))}

      <ul className="mt-10 grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-4" aria-label="Plans">
        {sold.map((p, i) => <PlanTile key={p.id} plan={p} prev={sold[i - 1]} interval={interval} />)}
      </ul>

      <div className="mt-8 flex flex-col items-center gap-4 text-center">
        <p className="max-w-2xl text-sm text-muted">Starting a trial is free. Contact us to subscribe to a paid plan; no payment is taken on this website.</p>
        <ButtonLink href="/pricing" variant="secondary" icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />} className="flex-row-reverse">Compare every plan and limit</ButtonLink>
      </div>
    </div>
  );
}

function PlanTile({ plan: p, prev, interval }: { plan: PublicPlan; prev?: PublicPlan; interval: Interval }) {
  const price = priceFor(p, interval);
  const saving = interval === "annual" ? annualSaving(p) : null;
  const cta = ctaFor(p);
  const prevKeys = new Set(prev?.features.map((f) => f.key));
  const added = prev ? p.features.filter((f) => !prevKeys.has(f.key)) : p.features.slice(0, 5);
  const limits = [
    { icon: Users, label: `${limit(p.limits.users)} users` },
    { icon: Building2, label: `${limit(p.limits.companies)} ${p.limits.companies === 1 ? "company" : "companies"}` },
    { icon: GitBranch, label: `${limit(p.limits.branches)} ${p.limits.branches === 1 ? "branch" : "branches"}` },
    { icon: HardDrive, label: `${megabytes(p.limits.storage_mb)} storage` },
  ];

  return (
    <li className={clsx(
      "group relative flex flex-col rounded-2xl p-6 transition duration-300 hover:-translate-y-1",
      p.is_featured
        ? "border-2 border-brand-600 bg-linear-to-b from-brand-50 to-white shadow-xl shadow-brand-600/15 lg:-my-3 lg:py-9"
        : "border border-line bg-white hover:border-brand-300 hover:shadow-(--shadow-pop)",
    )}>
      {p.is_featured && (
        <span className="absolute -top-3.5 left-6 inline-flex items-center gap-1 rounded-full bg-brand-600 px-3 py-1 text-xs font-semibold text-white shadow-md">
          <Sparkles className="h-3 w-3" aria-hidden="true" /> Recommended
        </span>
      )}
      <h3 className="font-display text-lg font-semibold text-ink">{p.name}</h3>
      {p.tagline && <p className="mt-0.5 min-h-10 text-sm text-muted">{p.tagline}</p>}

      <p className="mt-5 flex flex-wrap items-baseline gap-x-1.5">
        <span key={`${interval}-${price.label}`} className="eg-rise num font-display text-3xl font-semibold tracking-tight text-ink xl:text-4xl" style={{ animationDuration: "0.45s" }}>{price.label.replace(/\.00$/, "")}</span>
        {price.suffix && <span className="text-sm text-muted">{price.suffix}</span>}
      </p>
      <p className="mt-1 min-h-5 text-xs text-ink-soft">
        {saving ? <span className="font-semibold text-brand-700">You save {saving.amount} a year</span> : price.note ?? gstNote(p)}
      </p>
      {saving && <p className="text-xs text-ink-soft">{gstNote(p)}</p>}

      <ul className="num mt-5 grid grid-cols-2 gap-2 border-y border-line-soft py-4 text-xs text-ink-soft">
        {limits.map(({ icon: Icon, label }) => (
          <li key={label} className="flex items-center gap-1.5"><Icon className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />{label}</li>
        ))}
      </ul>

      <div className="mt-4 flex-1">
        {prev && <p className="text-xs font-semibold text-ink">Everything in {prev.name}{added.length ? ", plus:" : ", with higher limits"}</p>}
        <ul className="mt-2 space-y-1.5">
          {added.map((f) => (
            <li key={f.key} className="flex items-start gap-2 text-sm text-ink-soft"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />{f.label}</li>
          ))}
          {!prev && p.features.length > added.length && (
            <li className="pl-6 text-xs text-muted">and {p.features.length - added.length} more</li>
          )}
        </ul>
      </div>

      <ButtonLink href={cta.href} variant={p.is_featured ? "primary" : "secondary"} className="mt-6 w-full justify-center">{cta.label}</ButtonLink>
    </li>
  );
}
