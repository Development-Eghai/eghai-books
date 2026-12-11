"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ScrollText, ShieldCheck } from "lucide-react";
import { Alert, EmptyState, Pagination, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { ApiError, errorMessage, get, useApi } from "@/lib/api";
import { dateTime, number, titleCase } from "@/lib/format";
import type { Paged } from "@/lib/types";
import { ClientPicker, type PickedClient } from "./client-picker";
import { JsonSummary } from "./json-summary";
import { ErrorState, RequirePermission, TableSkeleton } from "./ui";
import type { AuditRow, AuditVerify, ClientDetail } from "./types";

type Scope = "all" | "platform" | "client";

export function AuditViewer() {
  const initialTenant = useSearchParams().get("tenant_id");
  const [scope, setScope] = useState<Scope>(initialTenant ? "client" : "all");
  const [client, setClient] = useState<PickedClient | null>(null);
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [page, setPage] = useState(1);
  const dAction = useDebounced(action.trim(), 350);
  const dActor = useDebounced(actor.trim(), 350);

  // a deep link from a client profile preselects that client
  const preload = useApi<ClientDetail>(initialTenant && !client ? `/admin/clients/${initialTenant}` : null, { admin: true });
  const picked = client ?? (preload.data ? { id: preload.data.tenant.id, name: preload.data.tenant.name, code: preload.data.tenant.client_code } : null);
  const tenantId = scope === "client" ? picked?.id ?? (initialTenant && !client ? initialTenant : undefined) : undefined;

  const needsClient = scope === "client" && !tenantId;
  const { data, error, isValidating, mutate } = useApi<Paged<AuditRow>>(needsClient ? null : "/admin/audit-logs", {
    admin: true, params: { scope: scope === "platform" ? "platform" : undefined, tenant_id: tenantId, action: dAction, actor: dActor, page, page_size: 50 },
    swr: { keepPreviousData: true },
  });
  const filtered = scope !== "all" || !!dAction || !!dActor;

  const [verifying, setVerifying] = useState(false);
  const [verify, setVerify] = useState<AuditVerify | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  async function runVerify() {
    setVerifying(true);
    setVerifyError(null);
    try {
      setVerify(await get<AuditVerify>("/admin/audit-logs/verify", { admin: true }));
    } catch (e) {
      setVerify(null);
      setVerifyError(e instanceof ApiError && e.status === 403 ? "You do not have permission to verify the audit log." : errorMessage(e));
    } finally {
      setVerifying(false);
    }
  }

  return (
    <RequirePermission perm="audit.read">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold sm:text-2xl">Audit log</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Every admin and client action that matters, newest first. The log is tamper-evident: each record stores a hash of its content and of the record before it,
            so editing, deleting or reordering history breaks the chain and shows up when you verify.
          </p>
        </div>
        <Button variant="secondary" icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />} loading={verifying} onClick={() => void runVerify()}>Verify integrity</Button>
      </div>

      <div aria-live="polite" className="mb-4 empty:hidden">
        {verifyError && <Alert tone="danger" title="Verification could not run">{verifyError}</Alert>}
        {verify && verify.ok && (
          <Alert tone="success" title="Audit log verified">
            All <span className="num font-semibold">{number(verify.records)}</span> records in <span className="num font-semibold">{number(verify.chains)}</span> chain{verify.chains === 1 ? "" : "s"} verified.
          </Alert>
        )}
        {verify && !verify.ok && (
          <Alert tone="danger" title={`Integrity check failed in ${verify.failures.length} chain${verify.failures.length === 1 ? "" : "s"}`}>
            <p>Checked {number(verify.records)} records in {number(verify.chains)} chains. Escalate this to a Super Admin and preserve the database before anything else changes.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {verify.failures.map((f) => (
                <li key={f.chain}>
                  Chain <span className="font-mono text-xs">{f.chain}</span>: first bad record {f.first_bad_id ?? "unknown"} — {f.reason}
                </li>
              ))}
            </ul>
          </Alert>
        )}
      </div>

      <div className="mb-4 grid gap-3 rounded-[var(--radius-card)] border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Select label="Scope" value={scope} onChange={(e) => { setScope(e.target.value as Scope); setPage(1); }}>
          <option value="all">All activity</option>
          <option value="platform">Platform events (admin actions, plans, settings)</option>
          <option value="client">One client…</option>
        </Select>
        <Input label="Action starts with" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} placeholder="e.g. subscription." autoComplete="off" spellCheck={false} />
        <Input label="Actor" value={actor} onChange={(e) => { setActor(e.target.value); setPage(1); }} placeholder="name or email" autoComplete="off" />
        <div className="flex items-end">{filtered && <Button variant="ghost" onClick={() => { setScope("all"); setClient(null); setAction(""); setActor(""); setPage(1); }}>Clear filters</Button>}</div>
        {scope === "client" && (
          <div className="sm:col-span-2 lg:col-span-4">
            <ClientPicker value={picked} onChange={(c) => { setClient(c); setPage(1); }} label="Client" hint="Shows only that client's chain." />
          </div>
        )}
      </div>

      <div aria-live="polite">
        {needsClient ? (
          <EmptyState icon={<ScrollText className="h-8 w-8" aria-hidden="true" />} title="Choose a client" description="Search for a client above to see its audit trail." />
        ) : error && !data ? (
          <ErrorState error={error} onRetry={() => void mutate()} />
        ) : !data ? (
          <TableSkeleton rows={10} cols={7} />
        ) : data.items.length === 0 ? (
          <EmptyState icon={<ScrollText className="h-8 w-8" aria-hidden="true" />} title={filtered ? "No audit records match" : "No audit records yet"} />
        ) : (
          <>
            <TableWrap className={isValidating ? "opacity-70 transition-opacity" : "transition-opacity"}>
              <table className="w-full min-w-[1100px] border-collapse text-left text-[13px]">
                <thead><tr><Th>When</Th><Th>Actor</Th><Th>Action</Th><Th>Entity</Th><Th>Scope</Th><Th>IP</Th><Th>Details</Th><Th>Hash</Th></tr></thead>
                <tbody>
                  {data.items.map((r) => (
                    <tr key={r.id} className="align-top hover:bg-canvas/60">
                      <Td className="whitespace-nowrap" num>{dateTime(r.at)}</Td>
                      <Td className="min-w-[150px]">{r.actor ?? "System"}<span className="block text-[11px] text-muted">{titleCase(r.actor_type)}</span></Td>
                      <Td className="whitespace-nowrap font-mono text-xs">{r.action}</Td>
                      <Td className="whitespace-nowrap">{titleCase(r.entity_type) || "—"}{r.entity_id && <span className="block font-mono text-[11px] text-muted">{r.entity_id.slice(0, 8)}</span>}</Td>
                      <Td className="whitespace-nowrap">{r.tenant_id ? <Link href={`/admin/clients/${r.tenant_id}`} className="text-brand-700 hover:underline">Client</Link> : <span className="text-muted">Platform</span>}</Td>
                      <Td className="whitespace-nowrap font-mono text-xs" num>{r.ip ?? "—"}</Td>
                      <Td className="min-w-[240px]"><JsonSummary value={r.summary} /></Td>
                      <Td className="whitespace-nowrap font-mono text-[11px] text-muted" num>{r.hash}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />
          </>
        )}
      </div>
    </RequirePermission>
  );
}
