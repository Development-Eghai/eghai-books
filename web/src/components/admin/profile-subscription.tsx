"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Alert, Badge, Card, CardHeader, DefList, EmptyState } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { date, dateTime, relativeDays, titleCase } from "@/lib/format";
import { adminCan } from "@/lib/session";
import { JsonSummary } from "./json-summary";
import { NoteDialog } from "./client-action-dialogs";
import { SimpleTable } from "./simple-table";
import { LifetimeMark, StatusBadge } from "./status-badge";
import { describeUserAgent, durationLabel, expiryDate } from "./helpers";
import type { ClientDetail } from "./types";

const SOURCES: Record<string, string> = {
  self_serve: "Self-serve sign-up", admin_grant: "Free access granted by eGhai", payment: "Online payment", offline_payment: "Offline payment", admin_manual: "Issued manually by eGhai",
};

export function SubscriptionTab({ d }: { d: ClientDetail }) {
  const a = d.access;
  const current = d.subscriptions.find((s) => s.is_current);
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Current subscription" />
        {!a.subscription_id ? (
          <p className="text-sm text-muted">This client has no current subscription.</p>
        ) : (
          <DefList items={[
            { label: "Plan", value: <span className="font-medium">{a.plan_name ?? "—"}</span> },
            { label: "Subscription status", value: <StatusBadge kind="subscription" value={a.subscription_status} /> },
            { label: "Licence type", value: a.is_lifetime ? <LifetimeMark /> : <StatusBadge kind="license_type" value={a.license_type} /> },
            { label: "How it started", value: current ? SOURCES[current.source] ?? titleCase(current.source) : "—" },
            { label: "Starts", value: dateTime(a.starts_at) },
            { label: "Expires", value: a.is_lifetime || !a.expires_at ? "Never (lifetime / open-ended)" : dateTime(a.expires_at) },
            { label: "Time left", value: a.is_lifetime ? "No expiry" : relativeDays(a.days_remaining) },
            { label: "Grace period ends", value: a.grace_ends_at ? dateTime(a.grace_ends_at) : "—" },
            { label: "Billing interval", value: current ? titleCase(current.billing_interval) : "—" },
            { label: "Payment status", value: current ? titleCase(current.payment_status) : "—" },
          ]} />
        )}
      </Card>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Subscription history</h3>
        <SimpleTable rows={d.subscriptions} rowKey={(r) => r.id} emptyTitle="No subscriptions yet" minWidth={900}
          columns={[
            { header: "Plan", cell: (r) => <span className="font-medium">{r.plan}{r.is_current && <Badge className="ml-2" tone="info">Current</Badge>}</span> },
            { header: "Status", cell: (r) => <StatusBadge kind="subscription" value={r.status} /> },
            { header: "Source", cell: (r) => SOURCES[r.source] ?? titleCase(r.source) },
            { header: "Starts", cell: (r) => date(r.starts_at), num: true },
            { header: "Expires", cell: (r) => (r.expires_at ? expiryDate(r.expires_at) : "Never"), num: true },
            { header: "Ended", cell: (r) => date(r.ended_at), num: true },
            { header: "Payment", cell: (r) => titleCase(r.payment_status) },
            { header: "Note", cell: (r) => <span className="text-[13px] text-ink-soft">{r.note ?? "—"}</span>, className: "min-w-[220px]" },
          ]} />
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Lifecycle events</h3>
        <SimpleTable rows={d.events} rowKey={(r) => r.id} emptyTitle="No lifecycle events" minWidth={800}
          columns={[
            { header: "When", cell: (r) => dateTime(r.at), num: true, className: "whitespace-nowrap" },
            { header: "Event", cell: (r) => <span className="font-medium">{titleCase(r.type)}</span> },
            { header: "Status change", cell: (r) => (r.from || r.to ? <span>{r.from ? titleCase(r.from) : "—"} → {r.to ? titleCase(r.to) : "—"}</span> : "—") },
            { header: "By", cell: (r) => titleCase(r.actor_type) },
            { header: "Details", cell: (r) => <JsonSummary value={r.payload} />, className: "min-w-[260px]" },
          ]} />
      </section>
    </div>
  );
}

export function LicencesTab({ d }: { d: ClientDetail }) {
  return (
    <SimpleTable rows={d.licenses} rowKey={(r) => r.id} emptyTitle="No licences issued" minWidth={900}
      columns={[
        { header: "Licence key", cell: (r) => <span className="num font-mono text-[13px] font-medium">{r.license_key}</span>, className: "whitespace-nowrap" },
        { header: "Type", cell: (r) => <StatusBadge kind="license_type" value={r.type} /> },
        { header: "Status", cell: (r) => <StatusBadge kind="license" value={r.status} /> },
        { header: "Plan", cell: (r) => r.plan ?? "—" },
        { header: "Starts", cell: (r) => date(r.starts_at), num: true },
        { header: "Expires", cell: (r) => (r.expires_at ? expiryDate(r.expires_at) : <LifetimeMark />), num: true },
        { header: "Reason", cell: (r) => <span className="text-[13px] text-ink-soft">{r.reason ?? "—"}</span>, className: "min-w-[220px]" },
      ]} />
  );
}

export function GrantsTab({ d }: { d: ClientDetail }) {
  return (
    <>
      <p className="mb-3 text-xs text-muted">Free-access grants given to this client. Reasons are internal and not shown to the client.</p>
      <SimpleTable rows={d.grants} rowKey={(r) => r.id} emptyTitle="No free access has been granted" emptyText="Use Grant free access to give this client access without payment." minWidth={900}
        columns={[
          { header: "Granted", cell: (r) => dateTime(r.created_at), num: true, className: "whitespace-nowrap" },
          { header: "By", cell: (r) => r.admin },
          { header: "Duration", cell: (r) => (r.lifetime ? <LifetimeMark /> : durationLabel(r.duration)) },
          { header: "Starts", cell: (r) => date(r.starts_at), num: true },
          { header: "Expires", cell: (r) => (r.lifetime || !r.expires_at ? "Never" : expiryDate(r.expires_at)), num: true },
          { header: "Reason", cell: (r) => <span className="text-[13px]">{r.reason}</span>, className: "min-w-[240px]" },
        ]} />
    </>
  );
}

export function PaymentsTab() {
  return (
    <EmptyState
      title="No payment records yet"
      description="Online (Razorpay) and offline payment recording, invoices and refunds arrive in Phase 2. Until then, paid licences issued manually carry an attested payment reference in their notes, not a verified payment."
    />
  );
}

export function ActivityTab({ d }: { d: ClientDetail }) {
  return (
    <>
      <p className="mb-3 text-xs text-muted">The 20 most recent sign-in sessions across all users of this business.</p>
      <SimpleTable rows={d.login_activity} rowKey={(r) => `${r.user}-${r.at}-${r.ip}`} emptyTitle="No sign-ins recorded" minWidth={760}
        columns={[
          { header: "User", cell: (r) => <span className="break-all">{r.user}</span> },
          { header: "Signed in", cell: (r) => dateTime(r.at), num: true, className: "whitespace-nowrap" },
          { header: "IP address", cell: (r) => <span className="num font-mono text-[13px]">{r.ip ?? "—"}</span> },
          { header: "Device", cell: (r) => <span title={r.user_agent ?? undefined}>{describeUserAgent(r.user_agent)}</span> },
          { header: "Session", cell: (r) => (r.revoked ? <Badge>Ended</Badge> : <span className="text-muted">—</span>) },
        ]} />
    </>
  );
}

export function AuditTab({ d, canOpenAudit }: { d: ClientDetail; canOpenAudit: boolean }) {
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>The 60 most recent records of this client&apos;s tamper-evident audit trail.</span>
        {canOpenAudit && <Link href={`/admin/audit?tenant_id=${d.tenant.id}`} className="font-medium text-brand-700 hover:underline">Open the full audit log for this client</Link>}
      </div>
      <SimpleTable rows={d.audit} rowKey={(r) => r.id} emptyTitle="No audit records" minWidth={860}
        columns={[
          { header: "When", cell: (r) => dateTime(r.at), num: true, className: "whitespace-nowrap" },
          { header: "Actor", cell: (r) => <span>{r.actor ?? "System"} <span className="text-xs text-muted">({titleCase(r.actor_type)})</span></span> },
          { header: "Action", cell: (r) => <span className="num font-mono text-[13px]">{r.action}</span> },
          { header: "Entity", cell: (r) => titleCase(r.entity_type) || "—" },
          { header: "Details", cell: (r) => <JsonSummary value={r.summary} />, className: "min-w-[260px]" },
        ]} />
    </>
  );
}

export function NotesTab({ d, permissions, onChanged }: { d: ClientDetail; permissions: string[]; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const canWrite = adminCan(permissions, "clients.write");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">Internal notes are visible to eGhai staff only.</p>
        {canWrite && <Button size="sm" icon={<Plus className="h-4 w-4" aria-hidden="true" />} onClick={() => setAdding(true)}>Add note</Button>}
      </div>
      {d.notes.length === 0 ? (
        <EmptyState title="No notes yet" description="Record context other staff should know: calls, commitments, special terms." />
      ) : (
        <ul className="space-y-2">
          {d.notes.map((n) => (
            <li key={n.id}>
              <Alert tone="info">
                <p className="whitespace-pre-wrap text-ink">{n.note}</p>
                <p className="mt-1 text-xs text-muted">{n.admin} · {dateTime(n.created_at)}</p>
              </Alert>
            </li>
          ))}
        </ul>
      )}
      {adding && <NoteDialog tenantId={d.tenant.id} onClose={() => setAdding(false)} onDone={onChanged} />}
    </div>
  );
}
