"use client";

import clsx from "clsx";
import Link from "next/link";
import { Check } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/layout";
import { limit, megabytes } from "@/lib/format";
import type { PublicPlan } from "@/lib/types";
import { annualSaving, ctaFor, gstNote, priceFor, type Interval } from "./plan-utils";

const VISIBLE_FEATURES = 6;

export function PlanCard({ plan, interval }: { plan: PublicPlan; interval: Interval }) {
  const price = priceFor(plan, interval);
  const saving = interval === "annual" && plan.annual_price && plan.monthly_price ? annualSaving(plan) : null;
  const cta = ctaFor(plan);
  const shown = plan.features.slice(0, VISIBLE_FEATURES);
  const more = plan.features.length - shown.length;
  const headingId = `plan-${plan.code}`;

  return (
    <Card className={clsx("flex h-full flex-col", plan.is_featured && "border-brand-600 ring-1 ring-brand-600")}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 id={headingId} className="text-lg font-semibold text-ink">{plan.name}</h3>
        {plan.is_featured && <Badge tone="brand">Featured</Badge>}
      </div>
      {plan.tagline && <p className="mt-1 text-sm text-muted">{plan.tagline}</p>}

      <div className="mt-5">
        <p className="num text-3xl font-semibold text-ink">{price.label}</p>
        {price.suffix && <p className="text-sm text-muted">{price.suffix}</p>}
        <p className="mt-1 text-xs text-ink-soft">{gstNote(plan)}</p>
        {price.note && <p className="mt-1 text-xs text-muted">{price.note}</p>}
        {saving && (
          <p className="num mt-2 inline-block rounded bg-brand-50 px-2 py-1 text-xs font-medium text-brand-800">
            Save {saving.amount} a year ({saving.percent}%) compared with paying monthly
          </p>
        )}
      </div>

      <ButtonLink href={cta.href} variant={plan.is_featured ? "primary" : "secondary"} className="mt-5 w-full" aria-describedby={headingId}>
        {cta.label}
      </ButtonLink>

      <dl className="mt-5 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-line-soft pt-4 text-sm">
        <Limit label="Free trial" value={plan.trial_days ? `${plan.trial_days} days` : "—"} />
        <Limit label="Users" value={limit(plan.limits.users)} />
        <Limit label="Storage" value={megabytes(plan.limits.storage_mb)} />
      </dl>

      {plan.features.length > 0 && (
        <div className="mt-4 border-t border-line-soft pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Includes</p>
          <ul className="mt-2 space-y-1.5 text-sm text-ink-soft">
            {shown.map((f) => (
              <li key={f.key} className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                <span>{f.label}</span>
              </li>
            ))}
          </ul>
          {more > 0 && (
            <p className="mt-2 text-sm">
              <Link href="#compare" className="font-medium text-brand-700 underline-offset-4 hover:underline">
                + {more} more in the comparison
              </Link>
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

function Limit({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="num font-medium text-ink">{value}</dd>
    </div>
  );
}
