"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Alert, Skeleton } from "@/components/ui/layout";
import { Input, RadioGroup, Select, Textarea } from "@/components/ui/form";
import { post, useApi } from "@/lib/api";
import { date } from "@/lib/format";
import { useToast } from "@/components/ui/toast";
import { ActionModal } from "./action-modal";
import { EntitlementEditor } from "./entitlement-editor";
import { currentEntitlements, diffEntitlements } from "./entitlements";
import { digitsOnly, expiryDate, istToday } from "./helpers";
import type { ClientDetail, EntValues, PlansResponse } from "./types";
import { useRunner } from "./use-runner";
import { ErrorState } from "./ui";

interface Common { tenantId: string; onClose: () => void; onDone: () => void }

/** Shared success handling: toast, refresh the profile, close. */
function useFinish(onDone: () => void, onClose: () => void) {
  const toast = useToast();
  return (message: string) => { toast.success(message); onDone(); onClose(); };
}

// ------------------------------------------------------------------ extend
export function ExtendDialog({ tenantId, expiresAt, onClose, onDone }: Common & { expiresAt: string | null }) {
  const { busy, message, fields, run } = useRunner();
  const finish = useFinish(onDone, onClose);
  const [how, setHow] = useState<"days" | "until">("days");
  const [days, setDays] = useState("");
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});

  const base = expiresAt && new Date(expiresAt).getTime() > Date.now() ? new Date(expiresAt) : new Date();
  const preview = how === "days" && days && Number(days) > 0 ? new Date(base.getTime() + Number(days) * 86400000).toISOString() : how === "until" && until ? `${until}T12:00:00+05:30` : null;

  async function submit() {
    const e: Record<string, string> = {};
    if (how === "days" && !(Number(days) > 0)) e.days = "Enter the number of days to add.";
    if (how === "until" && !until) e.until = "Choose the new expiry date.";
    if (reason.trim().length < 10) e.reason = "Enter an internal reason of at least 10 characters.";
    setErrs(e);
    if (Object.keys(e).length) return;
    const res = await run(() => post(`/admin/clients/${tenantId}/subscription/extend`, {
      days: how === "days" ? Number(days) : undefined, until: how === "until" ? until : undefined, reason: reason.trim(),
    }, { admin: true }));
    if (res.ok) finish("Subscription extended.");
  }
  const err = (k: string) => errs[k] ?? fields[k];

  return (
    <ActionModal title="Extend subscription" confirmLabel="Extend" busy={busy} message={message} onSubmit={() => void submit()} onClose={onClose}
      description={<>Current expiry: <strong>{expiryDate(expiresAt)}</strong>. History is kept.</>}>
      <RadioGroup name="extend-how" label="Extend by" value={how} onChange={setHow}
        options={[{ value: "days", label: "A number of days" }, { value: "until", label: "Until a date" }]} />
      {how === "days"
        ? <Input label="Days to add" inputMode="numeric" stepper={{ decimals: 0 }} value={days} onChange={(e) => setDays(digitsOnly(e.target.value))} error={err("days")} placeholder="e.g. 30"
            hint="Counted from the current expiry, or from today if it already expired." />
        : <Input label="New expiry date" type="date" min={istToday()} value={until} onChange={(e) => setUntil(e.target.value)} error={err("until")}
            hint="Access lasts through the whole of this day. Must be later than the current expiry." />}
      <Textarea label="Internal reason" required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} error={err("reason")} hint="Recorded in the audit log. At least 10 characters." />
      {preview && <Alert tone="info">New expiry: <strong>{date(preview)}</strong> (preview; the server sets the final date).</Alert>}
    </ActionModal>
  );
}

// ------------------------------------------------------------------ change plan
export function ChangePlanDialog({ tenantId, currentPlanId, onClose, onDone }: Common & { currentPlanId: string | null }) {
  const { busy, message, fields, run } = useRunner();
  const finish = useFinish(onDone, onClose);
  const plansQ = useApi<PlansResponse>("/admin/plans", { admin: true });
  const plans = useMemo(() => (plansQ.data?.plans ?? []).filter((p) => p.code !== "custom" && p.id !== currentPlanId && (p.status === "active")), [plansQ.data, currentPlanId]);
  const [planId, setPlanId] = useState("");
  const [reason, setReason] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const chosen = planId || plans[0]?.id || "";

  async function submit() {
    const e: Record<string, string> = {};
    if (!chosen) e.plan_id = "Choose a plan.";
    if (reason.trim().length < 10) e.reason = "Enter an internal reason of at least 10 characters.";
    setErrs(e);
    if (Object.keys(e).length) return;
    const res = await run(() => post(`/admin/clients/${tenantId}/subscription/change-plan`, { plan_id: chosen, reason: reason.trim() }, { admin: true }));
    if (res.ok) finish("Plan changed.");
  }
  const err = (k: string) => errs[k] ?? fields[k];

  return (
    <ActionModal title="Change plan" confirmLabel="Change plan" busy={busy} message={message} disabled={!chosen} onSubmit={() => void submit()} onClose={onClose}
      description="Dates stay the same. Features and limits switch to the new plan; bonus users and storage carry over.">
      {plansQ.error && <ErrorState error={plansQ.error} onRetry={() => void plansQ.mutate()} title="Plans could not be loaded" />}
      {plansQ.isLoading ? <Skeleton className="h-10 w-full" /> : (
        <Select label="New plan" required value={chosen} onChange={(e) => setPlanId(e.target.value)} error={err("plan_id")} hint="Active plans other than the current one.">
          {plans.length === 0 && <option value="">No other active plans</option>}
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      )}
      <Textarea label="Internal reason" required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} error={err("reason")} hint="Recorded in the audit log. At least 10 characters." />
      <Alert tone="warning">Custom limit or feature changes made on the current licence are replaced by the new plan&apos;s entitlements.</Alert>
    </ActionModal>
  );
}

// ------------------------------------------------------------------ limits & features
export function LimitsDialog({ tenantId, detail, onClose, onDone }: Common & { detail: ClientDetail }) {
  const { busy, message, fields, run } = useRunner();
  const finish = useFinish(onDone, onClose);
  const plansQ = useApi<PlansResponse>("/admin/plans", { admin: true });
  const catalogue = plansQ.data?.catalogue;
  const original = useMemo(() => (catalogue ? currentEntitlements(detail, catalogue) : null), [catalogue, detail]);
  const [draft, setDraft] = useState<EntValues | null>(null);
  const [reason, setReason] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const value = draft ?? original;

  async function submit() {
    if (!original || !value) return;
    const changes = diffEntitlements(original, value);
    const e: Record<string, string> = {};
    if (Object.keys(changes).length === 0) e.changes = "Change at least one limit, bonus or feature.";
    if (reason.trim().length < 10) e.reason = "Enter an internal reason of at least 10 characters.";
    setErrs(e);
    if (Object.keys(e).length) return;
    const res = await run(() => post(`/admin/clients/${tenantId}/subscription/limits`, { changes, reason: reason.trim() }, { admin: true }));
    if (res.ok) finish(`Entitlements updated (${Object.keys(changes).length} change${Object.keys(changes).length === 1 ? "" : "s"}).`);
  }
  const err = (k: string) => errs[k] ?? fields[k];
  const effective = detail.access.limits;

  return (
    <ActionModal
      title="Modify limits & features" size="xl" confirmLabel="Save changes" busy={busy} message={message} disabled={!value}
      onSubmit={() => void submit()} onClose={onClose}
      description="Changes apply to this client's current licence only. Before and after values are audited."
    >
      {plansQ.error && <ErrorState error={plansQ.error} onRetry={() => void plansQ.mutate()} title="The feature list could not be loaded" />}
      {plansQ.isLoading && <Skeleton className="h-40 w-full" />}
      {catalogue && value && original && (
        <>
          <p className="text-xs text-muted">
            Effective now (limit plus bonus): users {effective["limit.users"] === null ? "Unlimited" : effective["limit.users"] ?? "—"} · companies {effective["limit.companies"] === null ? "Unlimited" : effective["limit.companies"] ?? "—"} ·
            branches per company {effective["limit.branches"] === null ? "Unlimited" : effective["limit.branches"] ?? "—"} · storage {effective["limit.storage_mb"] === null ? "Unlimited" : `${effective["limit.storage_mb"] ?? "—"} MB`}
          </p>
          <EntitlementEditor catalogue={catalogue} value={value} original={original} onChange={setDraft} showBonus />
          {err("changes") && <p role="alert" className="text-xs font-medium text-danger-600">{err("changes")}</p>}
        </>
      )}
      <Textarea label="Internal reason" required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} error={err("reason")} hint="Recorded in the audit log. At least 10 characters." />
    </ActionModal>
  );
}

// ------------------------------------------------------------------ notify
export function NotifyDialog({ tenantId, ownerEmail, onClose, onDone }: Common & { ownerEmail: string }) {
  const { busy, message, fields, run } = useRunner();
  const finish = useFinish(onDone, onClose);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});

  async function submit() {
    const e: Record<string, string> = {};
    if (!subject.trim()) e.subject = "Enter a subject.";
    if (!body.trim()) e.message = "Enter a message.";
    setErrs(e);
    if (Object.keys(e).length) return;
    const res = await run(() => post(`/admin/clients/${tenantId}/notify`, { subject: subject.trim(), message: body.trim() }, { admin: true }));
    if (res.ok) finish("Email queued for delivery.");
  }
  const err = (k: string) => errs[k] ?? fields[k];

  return (
    <ActionModal title="Send notification email" confirmLabel="Send email" busy={busy} message={message} onSubmit={() => void submit()} onClose={onClose}
      description={<>Sent to the account owner at <strong>{ownerEmail}</strong>. Plain text; recorded in the audit log.</>}>
      <Input label="Subject" required maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} error={err("subject")} />
      <Textarea label="Message" required rows={6} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} error={err("message")} hint="Up to 4000 characters." />
    </ActionModal>
  );
}

// ------------------------------------------------------------------ note
export function NoteDialog({ tenantId, onClose, onDone }: Common) {
  const { busy, message, fields, run } = useRunner();
  const finish = useFinish(onDone, onClose);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | undefined>();

  async function submit() {
    if (!note.trim()) { setErr("Write a note."); return; }
    setErr(undefined);
    const res = await run(() => post(`/admin/clients/${tenantId}/notes`, { note: note.trim() }, { admin: true }));
    if (res.ok) finish("Note added.");
  }
  return (
    <ActionModal title="Add internal note" confirmLabel="Add note" busy={busy} message={message} onSubmit={() => void submit()} onClose={onClose}
      description="Visible to eGhai staff only. The client never sees internal notes.">
      <Textarea label="Note" required rows={5} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} error={err ?? fields.note} autoFocus />
    </ActionModal>
  );
}

// ------------------------------------------------------------------ plain confirmation with server call
export function ConfirmActionDialog({
  title, confirmLabel, tone, body, successMessage, request, onClose, onDone,
}: { title: string; confirmLabel: string; tone?: "primary" | "danger"; body: ReactNode; successMessage: string; request: () => Promise<unknown>; onClose: () => void; onDone: () => void }) {
  const { busy, message, run } = useRunner();
  const finish = useFinish(onDone, onClose);
  return (
    <ActionModal title={title} size="sm" confirmLabel={confirmLabel} tone={tone} busy={busy} message={message} onClose={onClose}
      onSubmit={() => void (async () => { const res = await run(request); if (res.ok) finish(successMessage); })()}>
      <div className="text-sm text-ink-soft">{body}</div>
    </ActionModal>
  );
}
