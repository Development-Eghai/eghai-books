"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { Badge, EmptyState, Pagination, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { useApi } from "@/lib/api";
import { date, dateTime, titleCase } from "@/lib/format";
import type { Paged } from "@/lib/types";
import { LifetimeMark, StatusBadge } from "./status-badge";
import { expiryDate } from "./helpers";
import { ErrorState, TableSkeleton } from "./ui";
import type { ClientRow, PlansResponse } from "./types";

export const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All statuses" },
  { value: "active", label: "Active (in good standing)" },
  { value: "trial", label: "Trial" },
  { value: "free", label: "Free access (incl. lifetime)" },
  { value: "paid", label: "Paid" },
  { value: "grace", label: "Grace period" },
  { value: "expired", label: "Expired" },
  { value: "suspended", label: "Suspended" },
  { value: "pending_approval", label: "Pending approval" },
];
const SORTS: { value: string; label: string }[] = [
  { value: "created_desc", label: "Newest registered" },
  { value: "created_asc", label: "Oldest registered" },
  { value: "name", label: "Business name (A–Z)" },
  { value: "client_code", label: "Client ID" },
  { value: "last_login", label: "Last sign-in (latest)" },
  { value: "expiry", label: "Expiry (soonest)" },
];
const FILTER_KEYS = ["status", "plan_id", "industry", "registered_from", "registered_to"] as const;

export function ClientsDirectory() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const val = (k: string, d = "") => sp.get(k) ?? d;

  const update = (patch: Record<string, string | undefined>, keepPage = false) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) p.set(k, v); else p.delete(k); }
    if (!keepPage) p.delete("page");
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  // debounced server-side search, mirrored into the URL
  const [qInput, setQInput] = useState(val("q"));
  const dq = useDebounced(qInput, 350);
  const latestDq = useRef(dq);
  latestDq.current = dq;
  useEffect(() => {
    if (dq.trim() !== val("q")) update({ q: dq.trim() || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq]);
  useEffect(() => {
    const u = sp.get("q") ?? "";
    if (u !== latestDq.current.trim()) setQInput(u); // back/forward navigation
  }, [sp]);

  const page = Math.max(1, Number(val("page", "1")) || 1);
  const pageSize = [25, 50, 100].includes(Number(val("page_size"))) ? Number(val("page_size")) : 25;
  const sort = val("sort", "created_desc");

  const list = useApi<Paged<ClientRow>>("/admin/clients", {
    admin: true,
    params: {
      q: val("q"), status: val("status"), plan_id: val("plan_id"), industry: val("industry"),
      registered_from: val("registered_from"), registered_to: val("registered_to"), sort, page, page_size: pageSize,
    },
    swr: { keepPreviousData: true },
  });
  const plansQ = useApi<PlansResponse>("/admin/plans", { admin: true });
  const refQ = useApi<{ industries: string[] }>("/public/reference");

  const activeFilters = FILTER_KEYS.filter((k) => val(k)).length + (val("q") ? 1 : 0);
  const clearAll = () => { setQInput(""); router.replace(pathname, { scroll: false }); };

  return (
    <div>
      <div className="mb-4 rounded-[var(--radius-card)] border border-line bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label htmlFor="client-search" className="mb-1.5 block text-sm font-medium text-ink">Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input
                id="client-search" type="search" value={qInput} onChange={(e) => setQInput(e.target.value)} autoComplete="off"
                placeholder="Name, email, phone, client ID or GSTIN"
                className="block h-10 w-full rounded-md border border-line bg-white pl-9 pr-3 text-sm placeholder:text-muted/70 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
              />
            </div>
          </div>
          <Select label="Status" value={val("status")} onChange={(e) => update({ status: e.target.value || undefined })}>
            {STATUS_FILTERS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
          {!plansQ.error ? (
            <Select label="Plan" value={val("plan_id")} onChange={(e) => update({ plan_id: e.target.value || undefined })}>
              <option value="">All plans</option>
              {(plansQ.data?.plans ?? []).filter((p) => p.code !== "custom").map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          ) : <div />}
          <Select label="Industry" value={val("industry")} onChange={(e) => update({ industry: e.target.value || undefined })}>
            <option value="">All industries</option>
            {(refQ.data?.industries ?? []).map((i) => <option key={i} value={i}>{i}</option>)}
          </Select>
          <Input label="Registered from" type="date" value={val("registered_from")} max={val("registered_to") || undefined} onChange={(e) => update({ registered_from: e.target.value || undefined })} />
          <Input label="Registered to" type="date" value={val("registered_to")} min={val("registered_from") || undefined} onChange={(e) => update({ registered_to: e.target.value || undefined })} />
          <Select label="Sort by" value={sort} onChange={(e) => update({ sort: e.target.value === "created_desc" ? undefined : e.target.value })}>
            {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </div>
        {activeFilters > 0 && (
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-line-soft pt-3 text-sm">
            <span className="text-muted">{activeFilters} filter{activeFilters === 1 ? "" : "s"} applied</span>
            <Button size="sm" variant="ghost" icon={<X className="h-4 w-4" aria-hidden="true" />} onClick={clearAll}>Clear filters</Button>
          </div>
        )}
      </div>

      <div aria-live="polite">
        {list.error && !list.data ? (
          <ErrorState error={list.error} onRetry={() => void list.mutate()} />
        ) : !list.data ? (
          <TableSkeleton rows={10} cols={8} />
        ) : list.data.items.length === 0 ? (
          <EmptyState
            title={activeFilters ? "No clients match these filters" : "No clients have registered yet"}
            description={activeFilters ? "Try a different search or clear the filters." : "Clients appear here as soon as they register."}
            action={activeFilters ? <Button variant="secondary" onClick={clearAll}>Clear filters</Button> : undefined}
          />
        ) : (
          <>
            <TableWrap className={list.isValidating ? "opacity-70 transition-opacity" : "transition-opacity"}>
              <table className="w-full min-w-[1500px] border-collapse text-left text-[13px]">
                <thead>
                  <tr>
                    {["Client ID", "Business name", "Owner", "Email", "Phone", "GSTIN", "Registered", "Plan", "Subscription", "Licence", "Expiry", "Last sign-in", "Account"].map((h) => <Th key={h}>{h}</Th>)}
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((c) => (
                    <tr key={c.id} className="cursor-pointer hover:bg-canvas/70" onClick={() => router.push(`/admin/clients/${c.id}`)}>
                      <Td className="whitespace-nowrap font-mono text-xs text-ink-soft" num>{c.client_code}</Td>
                      <Td className="min-w-[180px] font-medium">
                        <Link href={`/admin/clients/${c.id}`} onClick={(e) => e.stopPropagation()} className="text-brand-700 hover:underline">{c.business_name}</Link>
                      </Td>
                      <Td className="whitespace-nowrap">{c.owner_name}</Td>
                      <Td className="max-w-[220px] truncate" ><span title={c.email}>{c.email}</span></Td>
                      <Td className="whitespace-nowrap" num>{c.phone ?? "—"}</Td>
                      <Td className="whitespace-nowrap font-mono text-xs" num>{c.gstin ?? "—"}</Td>
                      <Td className="whitespace-nowrap" num>{date(c.registered_at)}</Td>
                      <Td className="whitespace-nowrap">{c.plan ?? "—"}</Td>
                      <Td><span title={c.subscription_status ? `Stored status: ${titleCase(c.subscription_status)}` : undefined}><StatusBadge kind="access" value={c.access_state} /></span></Td>
                      <Td>
                        {c.license_status ? (
                          <div className="flex flex-col items-start gap-0.5">
                            <StatusBadge kind="license" value={c.license_status} />
                            <span className="text-[11px] text-muted">{titleCase(c.license_type)}</span>
                          </div>
                        ) : "—"}
                      </Td>
                      <Td className="whitespace-nowrap" num>{c.is_lifetime ? <LifetimeMark /> : c.expires_at ? expiryDate(c.expires_at) : "—"}</Td>
                      <Td className="whitespace-nowrap" num>{c.last_login_at ? dateTime(c.last_login_at) : "Never"}</Td>
                      <Td>
                        <div className="flex flex-col items-start gap-0.5">
                          <StatusBadge kind="account" value={c.account_status} />
                          {c.approval_status === "pending" && <Badge tone="warning">Pending approval</Badge>}
                          {c.approval_status === "rejected" && <Badge tone="danger">Rejected</Badge>}
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Pagination page={list.data.page} pageSize={list.data.page_size} total={list.data.total} onPage={(p) => update({ page: p > 1 ? String(p) : undefined }, true)} />
              <label className="flex items-center gap-2 text-sm text-muted">
                Rows per page
                <select
                  value={pageSize} onChange={(e) => update({ page_size: e.target.value === "25" ? undefined : e.target.value })}
                  className="h-8 rounded-md border border-line bg-white px-2 text-sm text-ink"
                >
                  {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
