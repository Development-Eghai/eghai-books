"use client";

import { Check, Minus } from "lucide-react";
import { Alert, Badge, Card, CardHeader, DefList } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { date, dateTime, limit, megabytes, titleCase } from "@/lib/format";
import { Meter } from "./ui";
import { StatusBadge } from "./status-badge";
import { SimpleTable } from "./simple-table";
import type { ClientDetail, PlansResponse } from "./types";

export function OverviewTab({ d }: { d: ClientDetail }) {
  const { tenant, owner, usage, access, entitlements } = d;
  const plans = useApi<PlansResponse>("/admin/plans", { admin: true });
  const labels = new Map((plans.data?.catalogue.features ?? []).map((f) => [f.key, f.label]));
  const lim = access.limits;
  const bonusUsers = typeof entitlements["bonus.users"] === "number" ? (entitlements["bonus.users"] as number) : 0;
  const bonusStorage = typeof entitlements["bonus.storage_mb"] === "number" ? (entitlements["bonus.storage_mb"] as number) : 0;
  const featureKeys = Object.keys(access.features).sort();
  const hasLicence = !!access.license_id;

  return (
    <div className="space-y-4">
      {tenant.status === "suspended" && tenant.suspended_reason && (
        <Alert tone="danger" title="Account suspended">Reason shown to the client: {tenant.suspended_reason}</Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Account" />
          <DefList items={[
            { label: "Client ID", value: <span className="num font-mono text-[13px]">{tenant.client_code}</span> },
            { label: "Account status", value: <StatusBadge kind="account" value={tenant.status} /> },
            { label: "Registration approval", value: <StatusBadge kind="approval" value={tenant.approval_status} /> },
            { label: "Workspace setup", value: titleCase(tenant.setup_status) },
            { label: "Industry", value: tenant.industry ?? "—" },
            { label: "Country", value: tenant.country ?? "—" },
            { label: "Registered", value: dateTime(tenant.created_at) },
            { label: "Access right now", value: <span className="inline-flex flex-wrap items-center gap-1.5"><StatusBadge kind="access" value={access.state} /><StatusBadge kind="access_level" value={access.access} /></span> },
          ]} />
          {access.reason && <p className="mt-3 text-xs text-muted">Server note: {access.reason}</p>}
        </Card>
        <Card>
          <CardHeader title="Owner" />
          <DefList items={[
            { label: "Name", value: owner.name },
            { label: "Email", value: <span className="break-all">{owner.email}</span> },
            { label: "Email verified", value: owner.email_verified ? <Badge tone="success">Verified</Badge> : <Badge tone="warning">Not verified</Badge> },
            { label: "Mobile", value: owner.mobile ?? "—" },
            { label: "Last sign-in", value: dateTime(owner.last_login_at) },
            { label: "Two-step sign-in", value: owner.totp_enabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge> },
          ]} />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Usage" description="Current use against the licence limits (bonus included)." />
          <div className="space-y-4">
            <Meter label="Users" used={usage.users_active} limit={hasLicence ? lim["limit.users"] : undefined} />
            <Meter label="Companies" used={usage.companies} limit={hasLicence ? lim["limit.companies"] : undefined} />
            <Meter label="Branches (busiest company)" used={usage.branches_max_per_company} limit={hasLicence ? lim["limit.branches"] : undefined} />
          </div>
          {usage.users_pending > 0 && (
            <p className="mt-3 text-xs text-muted">{usage.users_pending} invitation{usage.users_pending === 1 ? "" : "s"} pending.</p>
          )}
        </Card>

        <Card>
          <CardHeader title="Entitlements and limits" description={hasLicence ? "From the client's current licence." : "No licence yet."} />
          {hasLicence && (
            <>
              <dl className="mb-4 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs uppercase tracking-wide text-muted">Users</dt><dd className="num font-medium">{limit(lim["limit.users"])}{bonusUsers > 0 && <span className="ml-1 text-xs font-normal text-muted">(incl. {bonusUsers} bonus)</span>}</dd></div>
                <div><dt className="text-xs uppercase tracking-wide text-muted">Companies</dt><dd className="num font-medium">{limit(lim["limit.companies"])}</dd></div>
                <div><dt className="text-xs uppercase tracking-wide text-muted">Branches per company</dt><dd className="num font-medium">{limit(lim["limit.branches"])}</dd></div>
                <div><dt className="text-xs uppercase tracking-wide text-muted">Storage</dt><dd className="num font-medium">{megabytes(lim["limit.storage_mb"])}{bonusStorage > 0 && <span className="ml-1 text-xs font-normal text-muted">(incl. {bonusStorage} MB bonus)</span>}</dd></div>
              </dl>
              <ul className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                {featureKeys.map((k) => (
                  <li key={k} className="flex items-center gap-2">
                    {access.features[k]
                      ? <Check className="h-4 w-4 shrink-0 text-brand-600" aria-label="Included" />
                      : <Minus className="h-4 w-4 shrink-0 text-muted" aria-label="Not included" />}
                    <span className={access.features[k] ? "text-ink" : "text-muted"}>{labels.get(k) ?? titleCase(k.replace(/^feature\./, ""))}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

export function BusinessTab({ d }: { d: ClientDetail }) {
  const companyName = new Map(d.companies.map((c) => [c.id, c.name]));
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-2 text-sm font-semibold">Legal entities</h3>
        <SimpleTable rows={d.legal_entities} rowKey={(r) => r.id} emptyTitle="No legal entity recorded"
          columns={[
            { header: "Legal name", cell: (r) => <span className="font-medium">{r.legal_name}</span> },
            { header: "Trade name", cell: (r) => r.trade_name ?? "—" },
            { header: "Constitution", cell: (r) => titleCase(r.constitution) || "—" },
            { header: "PAN", cell: (r) => <span className="num font-mono text-[13px]">{r.pan ?? "—"}</span> },
          ]} />
      </section>
      <section>
        <h3 className="mb-2 text-sm font-semibold">Companies</h3>
        <SimpleTable rows={d.companies} rowKey={(r) => r.id} emptyTitle="No companies"
          columns={[
            { header: "Name", cell: (r) => <span className="font-medium">{r.name}{r.is_primary && <Badge className="ml-2" tone="info">Primary</Badge>}</span> },
            { header: "City", cell: (r) => r.city ?? "—" },
            { header: "State code", cell: (r) => r.state_code ?? "—" },
            { header: "Currency", cell: (r) => r.base_currency },
            { header: "GST registered", cell: (r) => (r.gst_registered ? "Yes" : "No") },
            { header: "Status", cell: (r) => <StatusBadge kind="license" value={r.status} /> },
          ]} />
      </section>
      <section>
        <h3 className="mb-2 text-sm font-semibold">Branches</h3>
        <SimpleTable rows={d.branches} rowKey={(r) => r.id} emptyTitle="No branches"
          columns={[
            { header: "Name", cell: (r) => <span className="font-medium">{r.name}</span> },
            { header: "Code", cell: (r) => r.code ?? "—" },
            { header: "Company", cell: (r) => companyName.get(r.company_id) ?? "—" },
            { header: "City", cell: (r) => r.city ?? "—" },
            { header: "Status", cell: (r) => <StatusBadge kind="license" value={r.status} /> },
          ]} />
      </section>
    </div>
  );
}

export function GstTab({ d }: { d: ClientDetail }) {
  return (
    <>
      <p className="mb-3 text-xs text-muted">GSTINs are stored after a format and checksum check only. They are not confirmed with the GST portal.</p>
      <SimpleTable rows={d.gst_registrations} rowKey={(r) => r.id} emptyTitle="No GST registrations" emptyText="This client has not added a GSTIN."
        columns={[
          { header: "GSTIN", cell: (r) => <span className="num font-mono text-[13px] font-medium">{r.gstin}</span> },
          { header: "State code", cell: (r) => r.state_code ?? "—" },
          { header: "Type", cell: (r) => titleCase(r.type) || "—" },
          { header: "Effective from", cell: (r) => date(r.effective_from), num: true },
          { header: "Filing", cell: (r) => titleCase(r.filing_frequency) || "—" },
          { header: "Status", cell: (r) => <span className="inline-flex gap-1.5"><StatusBadge kind="license" value={r.status} />{r.is_default && <Badge tone="info">Default</Badge>}</span> },
        ]} />
    </>
  );
}

export function UsersTab({ d }: { d: ClientDetail }) {
  return (
    <SimpleTable rows={d.users} rowKey={(r) => r.id} emptyTitle="No users"
      columns={[
        { header: "Name", cell: (r) => <span className="font-medium">{r.name}{r.is_owner && <Badge className="ml-2" tone="brand">Owner</Badge>}</span> },
        { header: "Email", cell: (r) => <span className="break-all">{r.email}</span> },
        { header: "Role", cell: (r) => titleCase(r.role) },
        { header: "Status", cell: (r) => <Badge tone={r.status === "active" ? "success" : r.status === "invited" ? "warning" : "neutral"}>{titleCase(r.status)}</Badge> },
        { header: "Last sign-in", cell: (r) => dateTime(r.last_login_at), num: true },
      ]} />
  );
}
