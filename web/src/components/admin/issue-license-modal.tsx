"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Alert, Skeleton } from "@/components/ui/layout";
import { Checkbox, Input, RadioGroup, Select, Textarea } from "@/components/ui/form";
import { post, useApi } from "@/lib/api";
import { useToast } from "@/components/ui/toast";
import { ActionModal } from "./action-modal";
import { ClientPicker, type PickedClient } from "./client-picker";
import { EntitlementEditor } from "./entitlement-editor";
import { diffEntitlements, planEntitlements } from "./entitlements";
import { digitsOnly, durationLabel, istToday, previewExpiryDate } from "./helpers";
import { ErrorState } from "./ui";
import type { EntValues, PlansResponse } from "./types";
import { useRunner } from "./use-runner";

const TYPES = [
  { value: "trial", label: "Trial", hint: "Time-limited trial" },
  { value: "paid", label: "Paid", hint: "Needs a payment reference" },
  { value: "custom", label: "Custom", hint: "Negotiated terms" },
  { value: "enterprise", label: "Enterprise", hint: "Enterprise agreement" },
] as const;
const DURATIONS = ["d7", "d30", "d90", "m6", "y1", "custom"] as const;

interface IssueResult { license_key: string; license_id: string; subscription_id: string; type: string; expires_at: string | null }

export function IssueLicenseModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { busy, message, fields, run } = useRunner();
  const plansQ = useApi<PlansResponse>("/admin/plans", { admin: true });
  const plans = useMemo(() => (plansQ.data?.plans ?? []).filter((p) => p.code !== "custom" && p.status !== "inactive"), [plansQ.data]);
  const catalogue = plansQ.data?.catalogue;

  const [client, setClient] = useState<PickedClient | null>(null);
  const [type, setType] = useState<string>("trial");
  const [planId, setPlanId] = useState("");
  const [duration, setDuration] = useState<string>("d30");
  const [customDays, setCustomDays] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [billing, setBilling] = useState("none");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [customise, setCustomise] = useState(false);
  const [ent, setEnt] = useState<EntValues | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});

  // sensible default plan for the chosen licence type (a paid licence should not default to the trial plan)
  const wantedKind = type === "trial" ? "trial" : type === "enterprise" ? "enterprise" : "paid";
  const defaultPlan = plans.find((p) => p.kind === wantedKind && p.status === "active") ?? plans.find((p) => p.kind === wantedKind) ?? plans[0];
  const effectivePlanId = planId || defaultPlan?.id || "";
  const plan = plans.find((p) => p.id === effectivePlanId);
  const base = catalogue && plan ? planEntitlements(plan, catalogue) : null;
  const today = istToday();
  const expiryText = previewExpiryDate({ duration, customDays: customDays ? Number(customDays) : null, expiresOn });

  async function submit() {
    const e: Record<string, string> = {};
    if (!client) e.tenant_id = "Choose a client.";
    if (!effectivePlanId) e.plan_id = "Choose a plan.";
    if (type === "paid" && !reference.trim()) e.reference = "Enter the payment reference (e.g. bank transfer or cheque number).";
    if (duration === "custom" && !customDays && !expiresOn) e.custom_days = "Enter a number of days or an expiry date.";
    if (reason.trim().length < 10) e.reason = "Enter an internal reason of at least 10 characters.";
    setErrs(e);
    if (Object.keys(e).length) return;
    const overrides = customise && ent && base ? diffEntitlements(base, ent) : {};
    const res = await run(() => post<IssueResult>("/admin/licenses", {
      tenant_id: client!.id, type, plan_id: effectivePlanId, duration,
      custom_days: duration === "custom" && customDays ? Number(customDays) : undefined,
      expires_on: duration === "custom" && expiresOn ? expiresOn : undefined,
      billing_interval: type === "paid" || type === "enterprise" ? billing : "none",
      reference: reference.trim() || undefined, reason: reason.trim(),
      custom_entitlements: Object.keys(overrides).length ? overrides : undefined,
    }, { admin: true }));
    if (res.ok) {
      toast.success(`Licence ${res.value.license_key} issued to ${client!.name}.`);
      onDone();
      onClose();
    }
  }
  const err = (k: string) => errs[k] ?? fields[k];

  return (
    <ActionModal
      title="Issue licence" size="xl" confirmLabel="Issue licence" busy={busy} message={message} onSubmit={() => void submit()} onClose={onClose}
      disabled={plansQ.isLoading || !!plansQ.error}
      description="Replaces the client's current subscription with a new one. The previous licence is kept in history as superseded."
    >
      <Alert tone="info" title="Free and lifetime access">
        Free access and lifetime licences are not issued here. Open the client and use <strong>Grant free access</strong>.
        {client && <> <Link href={`/admin/clients/${client.id}`} className="font-medium text-brand-700 underline">Open {client.name}</Link></>}
      </Alert>
      {plansQ.error && <ErrorState error={plansQ.error} onRetry={() => void plansQ.mutate()} title="Plans could not be loaded" />}

      <ClientPicker value={client} onChange={setClient} required error={err("tenant_id")} />

      <RadioGroup name="lic-type" label="Licence type" value={type} onChange={(v) => { setType(v); setPlanId(""); setEnt(null); setCustomise(false); }} options={TYPES.map((t) => ({ value: t.value, label: t.label, hint: t.hint }))} error={err("type")} />

      <div className="grid gap-4 sm:grid-cols-2">
        {plansQ.isLoading ? <Skeleton className="h-16 w-full" /> : (
          <Select label="Plan" required value={effectivePlanId} onChange={(e) => { setPlanId(e.target.value); setEnt(null); }} error={err("plan_id")}>
            {plans.length === 0 && <option value="">No plans available</option>}
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === "draft" ? " (draft)" : ""}</option>)}
          </Select>
        )}
        {(type === "paid" || type === "enterprise") && (
          <Select label="Billing interval" value={billing} onChange={(e) => setBilling(e.target.value)} error={err("billing_interval")} hint="For your records; no invoice or charge is created.">
            <option value="none">Not specified</option><option value="monthly">Monthly</option><option value="annual">Annual</option>
          </Select>
        )}
      </div>

      <RadioGroup name="lic-duration" label="Duration" value={duration} onChange={setDuration} options={DURATIONS.map((d) => ({ value: d, label: durationLabel(d) }))} error={err("duration")} />
      {duration === "custom" && (
        <div className="grid gap-3 rounded-md border border-line-soft bg-canvas/60 p-3 sm:grid-cols-2">
          <Input label="Number of days" inputMode="numeric" stepper={{ decimals: 0 }} value={customDays} placeholder="e.g. 45" error={err("custom_days")}
            onChange={(e) => { setCustomDays(digitsOnly(e.target.value)); if (e.target.value) setExpiresOn(""); }} />
          <Input label="Or an expiry date" type="date" min={today} value={expiresOn} error={err("expires_on")}
            onChange={(e) => { setExpiresOn(e.target.value); if (e.target.value) setCustomDays(""); }} />
        </div>
      )}
      {expiryText && <p className="text-xs text-muted">Previewed expiry: <strong className="text-ink">{expiryText}</strong>. The server sets the final date.</p>}

      <Input
        label="Payment reference" required={type === "paid"} value={reference} onChange={(e) => setReference(e.target.value)} error={err("reference")} maxLength={200}
        hint={type === "paid"
          ? "Required for paid licences, e.g. bank transfer UTR or cheque number. It is an attested note recorded in the audit log, not a payment verified by a gateway."
          : "Optional note for your records, e.g. an agreement or ticket number."}
      />
      <Textarea label="Internal reason" required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} error={err("reason")} hint="Recorded in the audit log. At least 10 characters." />

      <div className="rounded-md border border-line p-3">
        <Checkbox label="Customise entitlements" hint="Override the plan's features or limits for this licence only." checked={customise}
          onChange={(e) => { setCustomise(e.target.checked); if (e.target.checked && base && !ent) setEnt(base); }} />
        {customise && catalogue && ent && base && (
          <div className="mt-4">
            <EntitlementEditor catalogue={catalogue} value={ent} original={base} onChange={setEnt} />
            {err("custom_entitlements") && <p role="alert" className="mt-2 text-xs font-medium text-danger-600">{err("custom_entitlements")}</p>}
          </div>
        )}
      </div>
    </ActionModal>
  );
}
