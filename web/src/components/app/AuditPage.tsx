"use client";

import { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Badge, EmptyState, PageHeader, Pagination, Skeleton, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Select } from "@/components/ui/form";
import { useApi } from "@/lib/api";
import { dateTime, titleCase } from "@/lib/format";
import { ErrorState } from "./errors";
import { NoAccess } from "./helpers";
import type { AuditItem } from "./types";
import { useWorkspace } from "./workspace";

const PAGE_SIZE = 25;

const PREFIXES: { value: string; label: string }[] = [
  { value: "", label: "All activity" },
  { value: "auth.", label: "Sign-in and password" },
  { value: "user.", label: "Users and invitations" },
  { value: "role.", label: "Roles" },
  { value: "company.", label: "Business profile" },
  { value: "gst.", label: "GST registrations" },
  { value: "subscription.", label: "Subscription" },
  { value: "license.", label: "Licence" },
  { value: "workspace.", label: "Workspace" },
];

const ACTION_LABEL: Record<string, string> = {
  "auth.login": "Signed in", "auth.logout": "Signed out", "auth.login_failed": "Failed sign-in attempt", "auth.registered": "Account created",
  "auth.email_verified": "Email verified", "auth.password_changed": "Password changed", "auth.password_reset": "Password reset",
  "company.updated": "Business profile updated", "gst.registration_added": "GST registration added", "gst.registration_updated": "GST registration updated",
  "user.invited": "User invited", "user.invitation_accepted": "Invitation accepted", "user.invitation_revoked": "Invitation revoked", "user.updated": "User role or status changed",
  "role.created": "Role created", "role.updated": "Role updated", "role.deleted": "Role deleted",
  "workspace.provisioned": "Workspace created", "subscription.trial_started": "Free trial started", "subscription.free_plan_started": "Free plan started",
  "subscription.expired": "Subscription expired", "subscription.grace_started": "Grace period started", "subscription.extended": "Subscription extended",
  "subscription.plan_changed": "Plan changed", "subscription.free_access_granted": "Free access granted by eGhai", "license.entitlements_changed": "Licence limits or features changed",
  "license.issued_manually": "Licence issued by eGhai",
};
const ENTITY_LABEL: Record<string, string> = {
  gst_registration: "GST registration", member: "User", invitation: "Invitation", tenant: "Business", company: "Company", role: "Role",
  subscription: "Subscription", license: "Licence", user: "User",
};
const entityLabel = (t: string) => ENTITY_LABEL[t] ?? titleCase(t);
const actionLabel = (a: string) => ACTION_LABEL[a] ?? titleCase(a.replace(".", " "));

function SummaryJson({ value }: { value: Record<string, unknown> | null }) {
  if (!value || Object.keys(value).length === 0) return <p className="text-sm text-muted">No further details were recorded.</p>;
  return <pre className="max-h-72 overflow-auto rounded-md bg-ink p-3 text-xs leading-relaxed text-white/90">{JSON.stringify(value, null, 2)}</pre>;
}

export function AuditPage() {
  const { can } = useWorkspace();
  const allowed = can("audit:view");
  const [page, setPage] = useState(1);
  const [prefix, setPrefix] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const { data, error, isLoading, mutate } = useApi<{ items: AuditItem[]; total: number; page: number; page_size: number }>(
    allowed ? "/app/audit-logs" : null,
    { params: { page, page_size: PAGE_SIZE, action: prefix || undefined }, swr: { keepPreviousData: true } },
  );
  const header = <PageHeader title="Audit Trail" description="A tamper-evident record of important changes in this business: who did what, and when." />;
  if (!allowed) return <>{header}<NoAccess what="the audit trail" permission="audit:view" /></>;

  return (
    <>
      {header}
      <div className="mb-4 max-w-xs">
        <Select label="Show" value={prefix} onChange={(e) => { setPrefix(e.target.value); setPage(1); setOpen(null); }}>
          {PREFIXES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </Select>
      </div>
      {error ? <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load the audit trail" /> : isLoading || !data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading audit trail">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-11" />)}</div>
      ) : data.items.length === 0 ? (
        <EmptyState title="Nothing recorded here yet" description={prefix ? "No activity of this kind has been recorded. Try showing all activity." : "Activity appears here as people use the business."} />
      ) : (
        <>
          <TableWrap>
            <Table>
              <thead><tr><Th className="w-8"><span className="sr-only">Details</span></Th><Th>When</Th><Th>Who</Th><Th>What happened</Th><Th>Record</Th></tr></thead>
              <tbody>
                {data.items.map((r) => {
                  const expanded = open === r.id;
                  return (
                    <Fragment key={r.id}>
                      <tr className={expanded ? "bg-canvas/60" : undefined}>
                        <Td className="pr-0">
                          <button type="button" onClick={() => setOpen(expanded ? null : r.id)} aria-expanded={expanded} aria-label={`${expanded ? "Hide" : "Show"} details for ${actionLabel(r.action)}`}
                            className="rounded p-1 text-muted hover:bg-canvas hover:text-ink">
                            <ChevronRight size={16} className={expanded ? "rotate-90 transition-transform" : "transition-transform"} aria-hidden />
                          </button>
                        </Td>
                        <Td num className="whitespace-nowrap">{dateTime(r.at)}</Td>
                        <Td>
                          <span className="break-all">{r.actor ?? "System"}</span>
                          {r.actor_type !== "user" && <Badge className="ml-1.5">{r.actor_type === "admin" ? "eGhai staff" : titleCase(r.actor_type)}</Badge>}
                        </Td>
                        <Td>
                          <span className="font-medium">{actionLabel(r.action)}</span>
                          <span className="block font-mono text-[11px] text-muted">{r.action}</span>
                        </Td>
                        <Td className="text-muted">{r.entity_type ? entityLabel(r.entity_type) : "—"}{r.entity_id && <span className="block font-mono text-[11px]">{r.entity_id.length > 13 ? `${r.entity_id.slice(0, 8)}…` : r.entity_id}</span>}</Td>
                      </tr>
                      {expanded && (
                        <tr className="bg-canvas/60"><td colSpan={5} className="border-b border-line-soft px-4 pb-4 pt-1"><SummaryJson value={r.summary} /></td></tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
          <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={(p) => { setPage(p); setOpen(null); }} />
        </>
      )}
    </>
  );
}
