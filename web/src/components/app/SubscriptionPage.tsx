"use client";

import { Check, Copy, Minus } from "lucide-react";
import { Alert, Badge, Card, CardHeader, DefList, PageHeader, Skeleton, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { date, megabytes, money, relativeDays, titleCase } from "@/lib/format";
import type { LicenseState } from "@/lib/types";
import { ErrorState } from "./errors";
import { copyText, LICENSE_STATE_LABEL, licenseTone, NoAccess } from "./helpers";
import type { SubscriptionData } from "./types";
import { UsageMeter } from "./UsageMeter";
import { useWorkspace } from "./workspace";

/** Labels for licensable features (mirrors backend/app/domain/features.py; unknown keys fall back to a readable name). */
const FEATURE_LABEL: Record<string, string> = {
  "feature.accounting": "Core accounting", "feature.sales": "Sales & invoicing", "feature.purchase": "Purchase management",
  "feature.gst": "GST & tax reports", "feature.inventory": "Inventory & stock", "feature.barcode": "Barcode scanning & labels",
  "feature.serial_tracking": "Serial number & warranty tracking", "feature.batch_expiry": "Batch & expiry tracking",
  "feature.banking": "Banking & reconciliation", "feature.cost_centres": "Cost centres", "feature.multi_branch": "Multiple branches & godowns",
  "feature.multi_company": "Multiple companies", "feature.custom_roles": "Custom roles & permissions",
  "feature.reports_advanced": "Advanced reports & scheduling", "feature.recurring": "Recurring invoices & expenses",
  "feature.manufacturing": "Manufacturing & stock journals", "feature.api_access": "API access",
  "feature.priority_support": "Priority support", "feature.data_export": "Full data export",
};
const featureLabel = (k: string) => FEATURE_LABEL[k] ?? titleCase(k.replace(/^feature\./, ""));

const LICENSE_TYPE: Record<string, string> = { trial: "Trial", paid: "Paid", free: "Free access", lifetime: "Lifetime", custom: "Custom", enterprise: "Enterprise" };
const INTERVAL: Record<string, string> = { monthly: "Monthly", annual: "Annual" };

function priceText(d: SubscriptionData): string {
  const p = d.plan;
  const ent = d.entitlements;
  if (p?.monthly_price) return `${money(p.monthly_price, p.currency)} per month${p.annual_price ? ` · ${money(p.annual_price, p.currency)} per year` : ""}`;
  if (p?.annual_price) return `${money(p.annual_price, p.currency)} per year`;
  switch (ent.license_type) {
    case "trial": return "Free during your trial";
    case "free": return "Free access granted by eGhai";
    case "lifetime": return "Lifetime licence, no recurring charge";
    default: return "Pricing agreed with eGhai";
  }
}

function Loading() {
  return <div className="space-y-4" aria-busy="true" aria-label="Loading subscription"><Skeleton className="h-44" /><Skeleton className="h-48" /><Skeleton className="h-56" /></div>;
}

export function SubscriptionPage() {
  const { can, ws } = useWorkspace();
  const toast = useToast();
  const allowed = can("subscription:view");
  const { data, error, isLoading, mutate } = useApi<SubscriptionData>(allowed ? "/app/subscription" : null);
  const header = <PageHeader title="Subscription" description="Your plan, licence, usage and subscription history." />;

  if (!allowed) return <>{header}<NoAccess what="subscription details" permission="subscription:view" /></>;
  if (error) return <>{header}<ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load your subscription" /></>;
  if (isLoading || !data) return <>{header}<Loading /></>;

  const ent = data.entitlements;
  const sub = data.subscription;
  const state = ent.state as LicenseState;
  const noExpiry = ent.expires_at === null;
  const noPaymentNeeded = state === "lifetime" || state === "free_approved";
  const enabled = Object.entries(ent.features).filter(([, on]) => on).map(([k]) => k);
  const disabled = Object.entries(ent.features).filter(([, on]) => !on).map(([k]) => k);
  const u = data.usage;
  const lim = ent.limits;

  async function copyKey() {
    if (!ent.license_key) return;
    if (await copyText(ent.license_key)) toast.success("Licence key copied.");
    else toast.error("Couldn't copy automatically. Select the key and copy it manually.");
  }

  return (
    <>
      {header}
      <div className="space-y-6">
        {noPaymentNeeded && (
          <Alert tone="success" title={state === "lifetime" ? "Lifetime licence" : "Free access"}>
            Your access was granted by eGhai and is active. No payment is needed.
          </Alert>
        )}
        {state === "grace_period" && <Alert tone="warning" title="Grace period">Your subscription has expired{ent.grace_ends_at ? ` and the grace period ends on ${date(ent.grace_ends_at)}` : ""}. Contact eGhai to renew and avoid restrictions.</Alert>}
        {state === "expired" && <Alert tone="danger" title="Subscription expired">You can view and export your data; new entries are blocked until you renew. Contact eGhai to renew.</Alert>}
        {ent.reason && !["grace_period", "expired"].includes(state) && <Alert tone={licenseTone(state) === "danger" ? "danger" : "info"}>{ent.reason}</Alert>}

        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="lg:col-span-2">
            <CardHeader title="Current plan" />
            <p className="font-display text-2xl font-semibold text-ink">{data.plan?.name ?? ent.plan_name ?? "No plan"}</p>
            <p className="num mt-1 text-sm text-ink-soft">{priceText(data)}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge tone={licenseTone(state)}>{LICENSE_STATE_LABEL[state] ?? titleCase(state)}</Badge>
              {ent.license_type && <Badge>{LICENSE_TYPE[ent.license_type] ?? titleCase(ent.license_type)} licence</Badge>}
            </div>
            {!noExpiry && <p className="num mt-4 text-sm text-ink-soft">{relativeDays(ent.days_remaining)}</p>}
          </Card>

          <Card className="lg:col-span-3">
            <CardHeader title="Licence details" />
            <DefList
              items={[
                { label: "Licence type", value: ent.license_type ? LICENSE_TYPE[ent.license_type] ?? titleCase(ent.license_type) : "—" },
                {
                  label: "Licence key",
                  value: ent.license_key ? (
                    <span className="inline-flex items-center gap-1.5">
                      <code className="font-mono text-[13px]">{ent.license_key}</code>
                      <button type="button" onClick={() => void copyKey()} aria-label="Copy licence key" className="rounded p-1 text-muted hover:bg-canvas hover:text-ink"><Copy size={14} aria-hidden /></button>
                    </span>
                  ) : "—",
                },
                { label: "Started", value: <span className="num">{date(ent.starts_at)}</span> },
                { label: "Expires", value: noExpiry ? "No expiry" : <span className="num">{date(ent.expires_at)}</span> },
                { label: "Renewal", value: noExpiry ? "Not applicable" : sub?.renewal_at ? <span className="num">{date(sub.renewal_at)}</span> : "Renewed on request" },
                { label: "Days remaining", value: noExpiry ? "No expiry" : <span className="num">{ent.days_remaining !== null && ent.days_remaining >= 0 ? ent.days_remaining : 0}</span> },
                ...(sub && INTERVAL[sub.billing_interval] ? [{ label: "Billing", value: INTERVAL[sub.billing_interval] }] : []),
                ...(ent.grace_ends_at ? [{ label: "Grace period ends", value: <span className="num">{date(ent.grace_ends_at)}</span> }] : []),
              ]}
            />
          </Card>
        </div>

        <Card>
          <CardHeader title="Usage" description="What you use compared with what your plan includes." />
          <div className="grid gap-5 sm:grid-cols-2">
            <UsageMeter label="Users" used={u.users_total} max={lim["limit.users"]} hint={`${u.users_active} active, ${u.users_pending} invited (invitations count towards the limit)`} />
            <UsageMeter label="Companies" used={u.companies} max={lim["limit.companies"]} />
            <UsageMeter label="Branches per company" used={u.branches_max_per_company} max={lim["limit.branches"]} hint="The company with the most branches" />
            <UsageMeter label="Storage" used={u.storage_mb} max={lim["limit.storage_mb"]} format={megabytes} />
          </div>
        </Card>

        <Card>
          <CardHeader title="Included features" description="Features switched on for your licence." />
          <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {enabled.map((k) => <li key={k} className="flex items-start gap-2 text-sm text-ink"><Check size={16} className="mt-0.5 shrink-0 text-brand-600" aria-hidden />{featureLabel(k)}</li>)}
            {disabled.map((k) => <li key={k} className="flex items-start gap-2 text-sm text-muted"><Minus size={16} className="mt-0.5 shrink-0" aria-hidden /><span>{featureLabel(k)} <span className="text-xs">(not in your plan)</span></span></li>)}
          </ul>
        </Card>

        {!noPaymentNeeded && (
          <Alert tone="info" title={data.payments_available ? "Plan changes" : "Upgrade, renew or change your plan"}
            actions={<ButtonLink href="/contact" size="sm" variant="secondary">Contact eGhai</ButtonLink>}>
            {data.payments_available
              ? "You can change or renew your plan from here."
              : "Plans are arranged with the eGhai team: contact us to upgrade, renew or change your plan. No payment is taken inside the app."}
          </Alert>
        )}

        <section aria-labelledby="hist-h">
          <h2 id="hist-h" className="mb-2 text-base font-semibold">Subscription history</h2>
          {data.history.length === 0 ? <p className="text-sm text-muted">No history yet.</p> : (
            <TableWrap>
              <Table>
                <thead><tr><Th>Plan</Th><Th>Status</Th><Th>Source</Th><Th>Started</Th><Th>Expires</Th><Th>Current</Th></tr></thead>
                <tbody>
                  {data.history.map((h, i) => (
                    <tr key={i}>
                      <Td className="font-medium">{h.plan}</Td>
                      <Td>{titleCase(h.status)}</Td>
                      <Td>{h.source === "admin_grant" ? "Granted by eGhai" : titleCase(h.source)}</Td>
                      <Td num className="whitespace-nowrap">{date(h.starts_at)}</Td>
                      <Td num className="whitespace-nowrap">{h.expires_at ? date(h.expires_at) : "No expiry"}</Td>
                      <Td>{h.is_current ? <Badge tone="success">Current</Badge> : "—"}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          )}
        </section>
        {ws.tenant && <p className="text-xs text-muted">Client code: <span className="num">{ws.tenant.client_code}</span>. Quote it when you contact eGhai about your subscription.</p>}
      </div>
    </>
  );
}
