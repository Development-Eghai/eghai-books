"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { EmptyState, PageHeader, Pagination, Skeleton, Table, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { ErrorState } from "@/components/app/errors";
import { currentFinancialYear, ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { Menu, MenuItem } from "@/components/app/Menu";
import { useWorkspace } from "@/components/app/workspace";
import { useApi } from "@/lib/api";
import { date } from "@/lib/format";
import type { Page, VoucherSummary } from "@/lib/books/types";
import { StatusBadge, todayISO } from "@/components/books/shared";
import { fmtMoney, monthBounds, prevMonthBounds } from "@/components/books/reports/format";
import { VOUCHER_TYPES, VoucherTypeBadge } from "./voucher-meta";

const PAGE_SIZE = 50;
type Mode = "daybook" | "expenses";
type Preset = "month" | "last" | "fy" | "all" | "custom";

const TEXT = {
  daybook: {
    title: "Day Book & Vouchers", partyHeader: "Party / narration",
    description: "Every posted voucher in date order: sales, purchases, receipts, payments, journals, contras and expenses. Cancelled vouchers stay listed.",
    empty: "No vouchers match these filters", emptyHint: "Try a wider date range, or clear the filters.",
  },
  expenses: {
    title: "Expenses", partyHeader: "Narration",
    description: "Day-to-day expenses paid from cash or bank. Open one to see its entries or cancel it.",
    empty: "No expenses match these filters", emptyHint: "Try a wider date range, or record an expense.",
  },
} as const;

function Inner({ mode }: { mode: Mode }) {
  const t = TEXT[mode];
  const { ws, can, writable } = useWorkspace();
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  // ---- filter state lives in the URL, so Back from a voucher returns to the same list
  const today = todayISO();
  const month = monthBounds(today);
  const last = prevMonthBounds(today);
  const fyc = currentFinancialYear(ws.company?.fy_start_month ?? 4);
  const fy = { from: fyc.from.toISOString().slice(0, 10), to: fyc.to.toISOString().slice(0, 10) };

  const from = sp.has("from") ? sp.get("from") ?? "" : month.from;
  const to = sp.has("to") ? sp.get("to") ?? "" : month.to;
  const status = sp.get("status") ?? "";
  const q = sp.get("q") ?? "";
  const types = mode === "expenses" ? ["expense"] : (sp.get("type") ?? "").split(",").filter(Boolean);
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const preset: Preset =
    !from && !to ? "all" : from === month.from && to === month.to ? "month" : from === last.from && to === last.to ? "last"
      : from === fy.from && to === fy.to ? "fy" : "custom";
  const rangeError = from && to && to < from ? "The end date cannot be before the start date." : undefined;

  const spRef = useRef(sp);
  spRef.current = sp;
  const patchUrl = useCallback((patch: Record<string, string | null>, keepPage = false) => {
    const next = new URLSearchParams(spRef.current.toString());
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
    if (!keepPage) next.delete("page");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [router, pathname]);

  // search box: local text, pushed to the URL after a short pause
  const [text, setText] = useState(q);
  const debounced = useDebounced(text, 300);
  useEffect(() => {
    if (debounced !== (spRef.current.get("q") ?? "")) patchUrl({ q: debounced || null });
  }, [debounced, patchUrl]);

  function choosePreset(p: Preset) {
    if (p === "month") patchUrl({ from: null, to: null });
    else if (p === "last") patchUrl({ from: last.from, to: last.to });
    else if (p === "fy") patchUrl({ from: fy.from, to: fy.to });
    else if (p === "all") patchUrl({ from: "", to: "" });
    // "custom" is just the label shown after editing a date by hand
  }

  function toggleType(key: string) {
    const next = types.includes(key) ? types.filter((x) => x !== key) : [...types, key];
    patchUrl({ type: next.length ? next.join(",") : null });
  }

  const filtered = !!status || !!q || (mode === "daybook" && types.length > 0) || preset !== "month";
  const { data, error, isLoading, mutate } = useApi<Page<VoucherSummary>>(rangeError ? null : "/app/vouchers", {
    params: { type: types.join(","), status, q, from, to, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE },
  });

  // ---- header actions
  const canCreate = mode === "expenses" ? can("expense:create") : can("voucher:create");
  const actions = !canCreate ? undefined : mode === "expenses" ? (
    writable
      ? <ButtonLink href="/app/accounting/expenses/new" icon={<Plus size={16} aria-hidden />}>Record expense</ButtonLink>
      : <Button disabled icon={<Plus size={16} aria-hidden />}>Record expense</Button>
  ) : writable ? (
    <Menu label="New voucher" align="right" width="w-56" chevron={false}
      triggerClassName="h-10 bg-brand-600 px-4 font-medium text-white shadow-sm hover:bg-brand-700!"
      trigger={<><Plus size={16} aria-hidden /> New voucher <ChevronDown size={14} aria-hidden /></>}>
      <MenuItem href="/app/accounting/vouchers/new?type=journal">Journal voucher</MenuItem>
      <MenuItem href="/app/accounting/vouchers/new?type=contra">Contra (cash / bank transfer)</MenuItem>
    </Menu>
  ) : <Button disabled icon={<Plus size={16} aria-hidden />}>New voucher</Button>;

  return (
    <>
      <PageHeader title={t.title} description={t.description} actions={actions} />
      <ReadOnlyNotice />

      <div className="mb-4 space-y-4 rounded-[var(--radius-card)] border border-line bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_11rem_10rem_10rem_9rem]">
          <Input label="Search" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Number, party, narration or reference" autoComplete="off" />
          <Select label="Period" value={preset} onChange={(e) => choosePreset(e.target.value as Preset)}>
            <option value="month">This month</option>
            <option value="last">Last month</option>
            <option value="fy">This financial year</option>
            <option value="all">All dates</option>
            {preset === "custom" && <option value="custom">Custom dates</option>}
          </Select>
          <Input label="From" type="date" value={from} max={to || undefined} onChange={(e) => patchUrl({ from: e.target.value })} />
          <Input label="To" type="date" value={to} min={from || undefined} error={rangeError} onChange={(e) => patchUrl({ to: e.target.value })} />
          <Select label="Status" value={status} onChange={(e) => patchUrl({ status: e.target.value || null })}>
            <option value="">All statuses</option>
            <option value="posted">Posted</option>
            <option value="cancelled">Cancelled</option>
          </Select>
        </div>
        {mode === "daybook" && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-ink">Voucher type <span className="text-xs font-normal text-muted">(none selected = all types)</span></legend>
            <div className="flex flex-wrap gap-2">
              {VOUCHER_TYPES.map((vt) => {
                const on = types.includes(vt.key);
                return (
                  <label key={vt.key} className={clsx(
                    "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-sm transition-colors focus-within:ring-2 focus-within:ring-brand-300",
                    on ? "border-brand-600 bg-brand-50 text-brand-800" : "border-line bg-white text-ink-soft hover:bg-canvas",
                  )}>
                    <input type="checkbox" className="h-3.5 w-3.5 accent-brand-600" checked={on} onChange={() => toggleType(vt.key)} />
                    {vt.label}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load the vouchers" />
      ) : rangeError ? null : isLoading || !data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading vouchers">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-11" />)}</div>
      ) : data.items.length === 0 ? (
        <EmptyState
          title={filtered ? t.empty : mode === "expenses" ? "No expenses recorded yet" : "No vouchers yet"}
          description={filtered ? t.emptyHint : mode === "expenses"
            ? "Expenses you record appear here."
            : "Vouchers appear here as you post invoices, bills, receipts, payments, journals and expenses."}
          action={filtered ? <Button variant="secondary" onClick={() => { setText(""); router.replace(pathname, { scroll: false }); }}>Reset filters</Button> : undefined}
        />
      ) : (
        <>
          <TableWrap>
            <Table>
              <caption className="sr-only">{t.title}</caption>
              <thead>
                <tr><Th>Date</Th><Th>Number</Th>{mode === "daybook" && <Th>Type</Th>}<Th>{t.partyHeader}</Th><Th align="right">Amount</Th><Th>Status</Th></tr>
              </thead>
              <tbody>
                {data.items.map((v) => {
                  const cancelled = v.status === "cancelled";
                  return (
                    <tr key={v.id} className="hover:bg-canvas/60">
                      <Td num className="whitespace-nowrap">{date(v.date)}</Td>
                      <Td className="whitespace-nowrap font-medium">
                        <Link href={`/app/accounting/vouchers/${v.id}`} className="text-brand-700 underline-offset-2 hover:underline">{v.number}</Link>
                      </Td>
                      {mode === "daybook" && <Td><VoucherTypeBadge type={v.type} /></Td>}
                      <Td className={clsx("max-w-xs", cancelled && "text-muted")}>
                        {v.party_name && <span className="block truncate font-medium">{v.party_name}</span>}
                        {v.narration && <span className="block truncate text-xs text-muted" title={v.narration}>{v.narration}</span>}
                        {v.reference && <span className="block truncate text-xs text-muted">Ref {v.reference}</span>}
                        {!v.party_name && !v.narration && !v.reference && <span className="text-muted">—</span>}
                      </Td>
                      <Td align="right" className={clsx("whitespace-nowrap", cancelled && "text-muted line-through")}>{fmtMoney(v.amount)}</Td>
                      <Td><StatusBadge status={v.status} /></Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={(p) => patchUrl({ page: p > 1 ? String(p) : null }, true)} />
        </>
      )}
    </>
  );
}

export function VoucherList({ mode }: { mode: Mode }) {
  if (mode === "expenses") {
    return (
      <RequirePermission permission="expense:view" what="expenses">
        {/* The expense list is read from GET /app/vouchers, which the server gates with voucher:view. */}
        <RequirePermission permission="voucher:view" what="the voucher list that expenses are read from">
          <Inner mode={mode} />
        </RequirePermission>
      </RequirePermission>
    );
  }
  return <RequirePermission permission="voucher:view" what="vouchers"><Inner mode={mode} /></RequirePermission>;
}
