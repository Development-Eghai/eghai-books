"use client";

import Link from "next/link";
import { useState } from "react";
import { KeyRound, Plus, Search } from "lucide-react";
import { EmptyState, Pagination, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { post, useApi } from "@/lib/api";
import { date } from "@/lib/format";
import type { Paged } from "@/lib/types";
import { ReasonDialog } from "./action-modal";
import { IssueLicenseModal } from "./issue-license-modal";
import { expiryDate } from "./helpers";
import { LifetimeMark, StatusBadge } from "./status-badge";
import { ErrorState, RequirePermission, TableSkeleton } from "./ui";
import { useAdminPerms } from "./use-runner";
import type { LicenseRow } from "./types";

type RowAction = { row: LicenseRow; action: "suspend" | "reactivate" | "revoke" };

export function LicensesManager() {
  const { can } = useAdminPerms();
  const canManage = can("licenses.manage");
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 350);
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [issuing, setIssuing] = useState(false);
  const [rowAction, setRowAction] = useState<RowAction | null>(null);

  const { data, error, isValidating, mutate } = useApi<Paged<LicenseRow>>("/admin/licenses", {
    admin: true, params: { q: dq, type, status, page, page_size: 25 }, swr: { keepPreviousData: true },
  });
  const filtered = !!(dq || type || status);
  const reset = () => { setQ(""); setType(""); setStatus(""); setPage(1); };

  return (
    <RequirePermission perm="licenses.read">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold sm:text-2xl">Licences</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Every licence issued to a client, including superseded history. Free and lifetime access is granted from the client&apos;s profile.</p>
        </div>
        {canManage && <Button icon={<Plus className="h-4 w-4" aria-hidden="true" />} onClick={() => setIssuing(true)}>Issue licence</Button>}
      </div>

      <div className="mb-4 grid gap-3 rounded-[var(--radius-card)] border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="lic-search" className="mb-1.5 block text-sm font-medium text-ink">Search</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input id="lic-search" type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} autoComplete="off" placeholder="Licence key, client name or ID"
              className="block h-10 w-full rounded-md border border-line bg-white pl-9 pr-3 text-sm placeholder:text-muted/70 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200" />
          </div>
        </div>
        <Select label="Type" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}>
          <option value="">All types</option>
          {["trial", "paid", "free", "lifetime", "custom", "enterprise"].map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
        </Select>
        <Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {["active", "suspended", "revoked", "expired", "superseded"].map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
        </Select>
        <div className="flex items-end">{filtered && <Button variant="ghost" onClick={reset}>Clear filters</Button>}</div>
      </div>

      <div aria-live="polite">
        {error && !data ? (
          <ErrorState error={error} onRetry={() => void mutate()} />
        ) : !data ? (
          <TableSkeleton rows={8} cols={8} />
        ) : data.items.length === 0 ? (
          <EmptyState icon={<KeyRound className="h-8 w-8" aria-hidden="true" />} title={filtered ? "No licences match these filters" : "No licences yet"}
            description={filtered ? "Try a different search or clear the filters." : "Licences appear when clients start a trial or receive access."} />
        ) : (
          <>
            <TableWrap className={isValidating ? "opacity-70 transition-opacity" : "transition-opacity"}>
              <table className="w-full min-w-[1100px] border-collapse text-left text-[13px]">
                <thead>
                  <tr><Th>Licence key</Th><Th>Client</Th><Th>Plan</Th><Th>Type</Th><Th>Status</Th><Th>Starts</Th><Th>Expires</Th><Th>Reason</Th>{canManage && <Th>Actions</Th>}</tr>
                </thead>
                <tbody>
                  {data.items.map((l) => (
                    <tr key={l.id} className="hover:bg-canvas/60">
                      <Td className="whitespace-nowrap font-mono text-xs font-medium" num>{l.license_key}</Td>
                      <Td className="min-w-[170px]">
                        <Link href={`/admin/clients/${l.tenant_id}`} className="font-medium text-brand-700 hover:underline">{l.client}</Link>
                        <span className="block font-mono text-[11px] text-muted">{l.client_code}</span>
                      </Td>
                      <Td className="whitespace-nowrap">{l.plan ?? "—"}</Td>
                      <Td><StatusBadge kind="license_type" value={l.type} /></Td>
                      <Td><StatusBadge kind="license" value={l.status} /></Td>
                      <Td className="whitespace-nowrap" num>{date(l.starts_at)}</Td>
                      <Td className="whitespace-nowrap" num>{l.is_lifetime ? <LifetimeMark /> : expiryDate(l.expires_at)}</Td>
                      <Td className="min-w-[200px] max-w-[320px] text-ink-soft">{l.reason ?? "—"}</Td>
                      {canManage && (
                        <Td className="whitespace-nowrap">
                          {l.status === "active" || l.status === "suspended" ? (
                            <div className="flex items-center gap-1.5">
                              {l.status === "active"
                                ? <Button size="sm" variant="secondary" onClick={() => setRowAction({ row: l, action: "suspend" })}>Suspend</Button>
                                : <Button size="sm" variant="secondary" onClick={() => setRowAction({ row: l, action: "reactivate" })}>Reactivate</Button>}
                              <Button size="sm" variant="ghost" className="!text-danger-700 hover:!bg-danger-50" onClick={() => setRowAction({ row: l, action: "revoke" })}>Revoke</Button>
                            </div>
                          ) : <span className="text-xs text-muted">No actions</span>}
                        </Td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />
          </>
        )}
      </div>

      {issuing && <IssueLicenseModal onClose={() => setIssuing(false)} onDone={() => void mutate()} />}
      {rowAction && (
        <ReasonDialog
          title={{ suspend: "Suspend licence", reactivate: "Reactivate licence", revoke: "Revoke licence" }[rowAction.action]}
          confirmLabel={{ suspend: "Suspend licence", reactivate: "Reactivate", revoke: "Revoke licence" }[rowAction.action]}
          tone={rowAction.action === "reactivate" ? "primary" : "danger"} minLength={5}
          confirmPhrase={rowAction.action === "revoke" ? "REVOKE" : undefined}
          description={
            rowAction.action === "revoke"
              ? <span className="text-danger-700">Revoking terminates {rowAction.row.client}&apos;s current subscription and blocks access. A revoked licence cannot be reactivated; you would issue or grant a new one.</span>
              : rowAction.action === "suspend"
                ? <>Suspends the current subscription of <strong>{rowAction.row.client}</strong>. They are blocked until it is reactivated.</>
                : <>Restores access for <strong>{rowAction.row.client}</strong> according to the existing dates.</>
          }
          successMessage={{ suspend: "Licence suspended.", reactivate: "Licence reactivated.", revoke: "Licence revoked." }[rowAction.action]}
          onSubmit={(reason) => post(`/admin/licenses/${rowAction.row.id}/action`, { action: rowAction.action, reason }, { admin: true })}
          onDone={() => void mutate()} onClose={() => setRowAction(null)}
        />
      )}
    </RequirePermission>
  );
}
