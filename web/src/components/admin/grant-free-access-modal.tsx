"use client";

import { useMemo, useState } from "react";
import { Alert, Skeleton } from "@/components/ui/layout";
import { Input, RadioGroup, Select, Textarea } from "@/components/ui/form";
import { post, useApi } from "@/lib/api";
import { date } from "@/lib/format";
import { adminCan } from "@/lib/session";
import { useToast } from "@/components/ui/toast";
import { ActionModal } from "./action-modal";
import { EntitlementEditor } from "./entitlement-editor";
import { fullEntitlementsPayload, planEntitlements } from "./entitlements";
import { digitsOnly, durationLabel, istToday, previewExpiryDate, startInstant } from "./helpers";
import type { EntValues, PlansResponse, SubscriptionResult } from "./types";
import { useRunner } from "./use-runner";
import { ErrorState } from "./ui";

const DURATIONS = ["d7", "d30", "d90", "m6", "y1", "lifetime", "custom"] as const;

/** Grant free access: the headline admin action. The server is authoritative for dates; the summary is a preview. */
export function GrantFreeAccessModal({
  tenantId, businessName, currentPlanId, permissions, onClose, onDone,
}: { tenantId: string; businessName: string; currentPlanId: string | null; permissions: string[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { busy, message, fields, run } = useRunner();
  const plansQ = useApi<PlansResponse>("/admin/plans", { admin: true });
  const canLifetime = adminCan(permissions, "subscriptions.grant_lifetime");

  const [duration, setDuration] = useState<string>("d30");
  const [customDays, setCustomDays] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [mode, setMode] = useState<"plan" | "custom">("plan");
  const [planId, setPlanId] = useState<string>("");
  const [ent, setEnt] = useState<EntValues | null>(null);
  const [startsOn, setStartsOn] = useState("");
  const [reason, setReason] = useState("");
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});

  const plans = useMemo(() => (plansQ.data?.plans ?? []).filter((p) => p.status === "active" && p.code !== "custom"), [plansQ.data]);
  const catalogue = plansQ.data?.catalogue;
  const effectivePlanId = planId || (plans.find((p) => p.id === currentPlanId)?.id ?? plans[0]?.id ?? "");
  const plan = plans.find((p) => p.id === effectivePlanId);

  const today = istToday();
  const startIsFuture = !!startsOn && startsOn > today;
  const expiryText = previewExpiryDate({ duration, startsOn, customDays: customDays ? Number(customDays) : null, expiresOn });

  function switchMode(next: "plan" | "custom") {
    setMode(next);
    if (next === "custom" && catalogue && !ent) setEnt(planEntitlements(plan, catalogue));
  }

  async function submit() {
    const errs: Record<string, string> = {};
    if (reason.trim().length < 10) errs.reason = "Enter an internal reason of at least 10 characters.";
    if (mode === "plan" && !effectivePlanId) errs.plan_id = "Choose a plan.";
    if (duration === "custom" && !customDays && !expiresOn) errs.custom_days = "Enter a number of days or an expiry date.";
    if (duration === "custom" && expiresOn && expiresOn < today) errs.expires_on = "The expiry date cannot be in the past.";
    if (startsOn && startsOn < today) errs.starts_on = "The start date cannot be in the past.";
    setClientErrors(errs);
    if (Object.keys(errs).length) return;

    const body = {
      plan_id: mode === "plan" ? effectivePlanId : undefined,
      duration,
      custom_days: duration === "custom" && customDays ? Number(customDays) : undefined,
      expires_on: duration === "custom" && expiresOn ? expiresOn : undefined,
      starts_on: startsOn || undefined,
      reason: reason.trim(),
      custom_entitlements: mode === "custom" && ent ? fullEntitlementsPayload(ent) : undefined,
    };
    const res = await run(() => post<SubscriptionResult>(`/admin/clients/${tenantId}/subscription/grant-free`, body, { admin: true }));
    if (res.ok) {
      toast.success(duration === "lifetime" ? "Lifetime free access granted." : `Free access granted until ${expiryText ?? "the chosen date"}.`);
      onDone();
      onClose();
    }
  }

  const err = (k: string) => clientErrors[k] ?? fields[k];
  const planLabel = mode === "custom" ? "custom entitlements" : plan ? `the ${plan.name} plan` : "the selected plan";
  const startPhrase = startIsFuture ? `Access starts on ${date(startInstant(startsOn).toISOString())}.` : "Access starts immediately.";

  return (
    <ActionModal
      title="Grant free access" size="xl" confirmLabel={duration === "lifetime" ? "Grant lifetime access" : "Grant free access"}
      description={<>No payment is taken. This replaces the current subscription of <strong>{businessName}</strong>; history is kept.</>}
      busy={busy} message={message} disabled={plansQ.isLoading || !!plansQ.error || (mode === "plan" && !effectivePlanId)}
      onSubmit={() => void submit()} onClose={onClose}
    >
      {plansQ.error && <ErrorState error={plansQ.error} onRetry={() => void plansQ.mutate()} title="Plans could not be loaded" />}

      <RadioGroup
        name="grant-duration" label="Duration" value={duration} onChange={(v) => setDuration(v)} error={err("duration")}
        options={DURATIONS.filter((d) => d !== "lifetime" || canLifetime).map((d) => ({ value: d, label: durationLabel(d) }))}
      />
      {duration === "custom" && (
        <div className="grid gap-3 rounded-md border border-line-soft bg-canvas/60 p-3 sm:grid-cols-2">
          <Input
            label="Number of days" inputMode="numeric" stepper={{ decimals: 0 }} placeholder="e.g. 45" value={customDays}
            onChange={(e) => { setCustomDays(digitsOnly(e.target.value)); if (e.target.value) setExpiresOn(""); }}
            error={err("custom_days")} hint="Counted from the start date."
          />
          <Input
            label="Or an expiry date" type="date" min={today} value={expiresOn}
            onChange={(e) => { setExpiresOn(e.target.value); if (e.target.value) setCustomDays(""); }}
            error={err("expires_on")} hint="Access lasts through the whole of this day (India time)."
          />
        </div>
      )}
      {duration === "lifetime" && (
        <Alert tone="warning" title="Lifetime access never expires">
          It cannot be extended or run out. It stays until a Super Admin suspends, cancels or terminates it. Only use it for commitments that were agreed.
        </Alert>
      )}

      <div>
        <RadioGroup
          name="grant-mode" label="What the client gets" value={mode} onChange={switchMode}
          options={[{ value: "plan", label: "A plan", hint: "Features and limits of an active plan" }, { value: "custom", label: "Custom entitlements", hint: "Choose features and limits yourself" }]}
        />
        {plansQ.isLoading && <Skeleton className="mt-3 h-10 w-full" />}
        {mode === "plan" && !plansQ.isLoading && (
          <Select className="mt-3" label="Plan" required value={effectivePlanId} onChange={(e) => setPlanId(e.target.value)} error={err("plan_id")}
            hint="Only active plans are listed. The current plan is selected by default.">
            {plans.length === 0 && <option value="">No active plans</option>}
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === currentPlanId ? " (current)" : ""}</option>)}
          </Select>
        )}
        {mode === "custom" && catalogue && (
          <div className="mt-3 space-y-3 rounded-md border border-line p-4">
            <Select
              label="Start from plan" value={effectivePlanId} onChange={(e) => { setPlanId(e.target.value); setEnt(planEntitlements(plans.find((p) => p.id === e.target.value), catalogue)); }}
              hint="Fills the settings below as a starting point. Changing this resets your edits."
            >
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            {ent && <EntitlementEditor catalogue={catalogue} value={ent} onChange={setEnt} />}
            {err("custom_entitlements") && <p role="alert" className="text-xs font-medium text-danger-600">{err("custom_entitlements")}</p>}
          </div>
        )}
      </div>

      <Input
        label="Start date (optional)" type="date" min={today} value={startsOn} onChange={(e) => setStartsOn(e.target.value)} error={err("starts_on")}
        hint="Leave empty to start now, or choose today or a future date."
      />
      {startIsFuture && (
        <Alert tone="warning" title="A future start date replaces the current access now">
          The new grant takes over from the client&apos;s current subscription immediately. Until {date(startInstant(startsOn).toISOString())} the client will have no access.
          Leave the start date empty if they should keep working in the meantime.
        </Alert>
      )}

      <Textarea
        label="Internal reason" required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} error={err("reason")}
        hint="Why is this free access being granted? Visible to staff in the audit log, not to the client. At least 10 characters."
      />

      <Alert className="sticky bottom-0 z-10 shadow-[0_-6px_12px_-6px_rgb(16_24_40/0.12)]" tone={duration === "lifetime" ? "warning" : "success"} title="What will happen">
        {duration === "lifetime"
          ? <>{businessName} will be granted <strong>lifetime free access</strong> with {planLabel}. It never expires — no payment required. {startPhrase}</>
          : expiryText === undefined
            ? <>Choose how long {businessName} should have free access.</>
            : <>{businessName} will be granted <strong>{duration === "custom" ? (customDays ? `${customDays} days` : "a custom period") : durationLabel(duration)}</strong> of free access on {planLabel} until <strong>{expiryText}</strong> — no payment required. {startPhrase}</>}
        <span className="mt-1 block text-xs text-muted">Dates are previewed here; the server sets the final dates when you confirm.</span>
      </Alert>
    </ActionModal>
  );
}
