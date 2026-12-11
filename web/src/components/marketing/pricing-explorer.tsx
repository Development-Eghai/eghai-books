"use client";

import clsx from "clsx";
import Link from "next/link";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, EmptyState, Skeleton } from "@/components/ui/layout";
import { errorMessage } from "@/lib/api";
import { PlanCard } from "./plan-card";
import { PlanComparison } from "./plan-comparison";
import { annualSaving, type Interval } from "./plan-utils";
import { usePlans } from "./use-plans";

/** The whole live pricing experience: loading / error / empty states, interval toggle, plan cards, comparison. */
export function PricingExplorer() {
  const { plans, error, isLoading, retry } = usePlans();
  const [interval, setInterval] = useState<Interval>("monthly");

  if (isLoading) return <PricingSkeleton />;

  if (error) {
    return (
      <Alert
        tone="danger"
        title="We could not load the plans just now"
        actions={<Button size="sm" variant="secondary" onClick={retry}>Try again</Button>}
      >
        {errorMessage(error)} You can still <Link href="/contact?topic=pricing" className="font-medium underline underline-offset-4">ask us about pricing</Link>.
      </Alert>
    );
  }

  if (!plans || plans.length === 0) {
    return (
      <EmptyState
        title="Plans are not published right now"
        description="Pricing is being updated. Tell us about your business and we will point you to the right plan."
        action={<ButtonLink href="/contact?topic=pricing">Contact us</ButtonLink>}
      />
    );
  }

  const sellsMonthly = plans.some((p) => p.monthly_price);
  const sellsAnnual = plans.some((p) => p.annual_price);
  const bestSaving = plans.reduce((max, p) => Math.max(max, annualSaving(p)?.percent ?? 0), 0);

  return (
    <div>
      {sellsMonthly && sellsAnnual && (
        <div className="mb-8 flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Billing interval" className="inline-flex rounded-md border border-line bg-white p-1">
            {(["monthly", "annual"] as const).map((i) => (
              <button
                key={i}
                type="button"
                aria-pressed={interval === i}
                onClick={() => setInterval(i)}
                className={clsx(
                  "rounded px-4 py-1.5 text-sm font-medium transition-colors",
                  interval === i ? "bg-brand-600 text-white" : "text-ink-soft hover:bg-canvas",
                )}
              >
                {i === "monthly" ? "Monthly" : "Annual"}
              </button>
            ))}
          </div>
          {bestSaving > 0 && <p className="text-sm text-ink-soft">Annual billing saves up to <span className="num font-semibold text-brand-800">{bestSaving}%</span> on plans with both prices.</p>}
        </div>
      )}

      <h2 className="sr-only">Plans</h2>
      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {plans.map((p) => (
          <li key={p.id}><PlanCard plan={p} interval={interval} /></li>
        ))}
      </ul>

      <div className="mt-6 space-y-3">
        <Alert tone="info" title="How to subscribe">
          Starting a trial is free and has no payment step. Paid plans are arranged with the eGhai team: <Link href="/contact?topic=pricing" className="font-medium underline underline-offset-4">contact us to subscribe</Link>. No payment is taken on this website. Plans, prices and limits on this page are loaded live from our system, so they are always current.
        </Alert>
      </div>

      <h2 id="compare" className="mt-14 scroll-mt-24 text-2xl font-semibold text-ink">Compare plans</h2>
      <p className="mb-5 mt-2 max-w-2xl text-ink-soft">Limits and features for every plan. Scroll sideways on small screens.</p>
      <PlanComparison plans={plans} />
    </div>
  );
}

function PricingSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading plans…</span>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-[var(--radius-card)] border border-line bg-white p-5">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="mt-2 h-4 w-2/3" />
            <Skeleton className="mt-6 h-9 w-1/2" />
            <Skeleton className="mt-6 h-10 w-full" />
            <Skeleton className="mt-6 h-24 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
