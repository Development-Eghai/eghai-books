"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { ErrorState } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { PartyPicker, PaymentBadge, StatusBadge } from "@/components/books/shared";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Card, EmptyState, PageHeader, PageSpinner, Pagination, Table, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import type { DocDirection, DocumentSummary, Page, Party } from "@/lib/books/types";
import { date, money } from "@/lib/format";
import { DOC_CONFIG } from "./config";

const PAGE_SIZE = 25;
const STATUSES = ["draft", "posted", "cancelled"] as const;
const PAYMENTS = ["unpaid", "partial", "paid", "overdue"] as const;

/** `party`: undefined = not touched (use the ?party_id= deep link, if any), null = cleared. */
interface Filters { status: string; payment: string; from: string; to: string; q: string; party: Party | null | undefined }

function oneOf<T extends string>(v: string | null, allowed: readonly T[]): string {
  return v && (allowed as readonly string[]).includes(v) ? v : "";
}

/** Sales invoices / purchase bills list with filters, status and payment badges, and pagination. */
export function DocumentList({ direction }: { direction: DocDirection }) {
  const cfg = DOC_CONFIG[direction];
  const sp = useSearchParams();
  const { can, writable } = useWorkspace();
  const [filters, setFilters] = useState<Filters>({
    status: oneOf(sp.get("status"), STATUSES), payment: oneOf(sp.get("payment"), PAYMENTS), from: sp.get("from") ?? "", to: sp.get("to") ?? "",
    q: sp.get("q") ?? "", party: undefined,
  });
  const [page, setPage] = useState(1);
  // a deep link such as ?party_id=<id> (from a customer page) needs the party's name for the filter box
  const linkedPartyId = sp.get("party_id");
  const linked = useApi<Party>(linkedPartyId ? `${cfg.partyApiPath}/${linkedPartyId}` : null);
  const partyFilter = filters.party !== undefined ? filters.party : linked.data ?? null;
  const partyId = filters.party !== undefined ? filters.party?.id : linkedPartyId ?? undefined;

  const q = useDebounced(filters.q.trim(), 300);
  const params = {
    status: filters.status || undefined, payment: filters.payment || undefined, from: filters.from || undefined, to: filters.to || undefined,
    q: q || undefined, party_id: partyId, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
  };
  const { data, error, isValidating, mutate } = useApi<Page<DocumentSummary>>(cfg.apiPath, { params, swr: { keepPreviousData: true } });

  const set = (patch: Partial<Filters>) => { setFilters((f) => ({ ...f, ...patch })); setPage(1); };
  const anyFilter = !!(filters.status || filters.payment || filters.from || filters.to || filters.q || partyId);
  const clear = () => { setFilters({ status: "", payment: "", from: "", to: "", q: "", party: null }); setPage(1); };

  const canCreate = can(`${cfg.permission}:create`);
  const newButton = canCreate && (writable
    ? <ButtonLink href={`${cfg.uiPath}/new`} icon={<Plus size={16} aria-hidden />}>New {cfg.noun}</ButtonLink>
    : <Button disabled title="Your subscription is read-only, so nothing new can be created." icon={<Plus size={16} aria-hidden />}>New {cfg.noun}</Button>);

  return (
    <RequirePermission permission={`${cfg.permission}:view`} what={cfg.listTitle.toLowerCase()}>
      <PageHeader
        title={cfg.listTitle}
        description={direction === "sale" ? "Invoices you have issued to customers, with what is still unpaid." : "Bills you have received from suppliers, with what is still to be paid."}
        actions={newButton || undefined}
      />
      <ReadOnlyNotice />

      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <Input label="Search" className="lg:col-span-3" value={filters.q} placeholder={`Number, reference or ${cfg.partyKind} name`} onChange={(e) => set({ q: e.target.value })} />
          <div className="lg:col-span-3">
            <PartyPicker
              kind={cfg.partyKind} label={cfg.partyLabel} value={partyFilter}
              onChange={(p) => set({ party: p })}
            />
          </div>
          <Select label="Status" className="lg:col-span-2" value={filters.status} onChange={(e) => set({ status: e.target.value, payment: e.target.value && e.target.value !== "posted" ? "" : filters.payment })}>
            <option value="">All</option>
            <option value="draft">Draft</option>
            <option value="posted">Posted</option>
            <option value="cancelled">Cancelled</option>
          </Select>
          <Select label="Payment" className="lg:col-span-2" value={filters.payment} onChange={(e) => set({ payment: e.target.value, status: e.target.value ? "posted" : filters.status })}>
            <option value="">Any</option>
            <option value="unpaid">Unpaid</option>
            <option value="partial">Part paid</option>
            <option value="paid">Paid</option>
            <option value="overdue">Overdue</option>
          </Select>
          <div className="hidden lg:col-span-2 lg:block" />
          <Input label="From" type="date" className="lg:col-span-3" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} />
          <Input label="To" type="date" className="lg:col-span-3" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} />
          <div className="flex items-end lg:col-span-3">
            {anyFilter && <Button variant="secondary" onClick={clear}>Clear filters</Button>}
          </div>
        </div>
      </Card>

      {error ? <ErrorState error={error} onRetry={() => void mutate()} title={`We couldn't load the ${cfg.nounPlural}`} />
        : !data ? <PageSpinner />
        : data.items.length === 0 ? (
          anyFilter ? (
            <EmptyState title={`No ${cfg.nounPlural} match these filters`} description="Try a different date range or clear the filters." action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
          ) : (
            <EmptyState
              title={`No ${cfg.nounPlural} yet`}
              description={direction === "sale" ? "Create your first invoice to bill a customer. Posted invoices appear here with their payment status." : "Record the bills you receive from suppliers. Posted bills appear here with what is still to be paid."}
              action={canCreate && writable ? <ButtonLink href={`${cfg.uiPath}/new`} icon={<Plus size={16} aria-hidden />}>New {cfg.noun}</ButtonLink> : undefined}
            />
          )
        ) : (
          <div aria-busy={isValidating || undefined}>
            <TableWrap>
              <Table>
                <thead>
                  <tr>
                    <Th>{direction === "sale" ? "Number" : "Our ref."}</Th><Th>Date</Th><Th>{cfg.partyLabel}</Th><Th align="right">Total</Th>
                    <Th align="right">Outstanding</Th><Th>Due</Th><Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((d) => (
                    <tr key={d.id} className="hover:bg-canvas/60">
                      <Td>
                        <Link href={`${cfg.uiPath}/${d.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                          {d.number ?? <span className="italic text-muted">Draft</span>}
                        </Link>
                        {d.reference_no && <span className="block text-xs text-muted">{direction === "sale" ? "Ref" : "Bill no."} {d.reference_no}</span>}
                      </Td>
                      <Td className="whitespace-nowrap">{date(d.invoice_date)}</Td>
                      <Td>{d.party_name ?? "—"}</Td>
                      <Td align="right" num>{money(d.grand_total)}</Td>
                      <Td align="right" num>{d.status === "posted" ? money(d.outstanding) : <span className="text-muted">—</span>}</Td>
                      <Td className="whitespace-nowrap">{d.status === "posted" && d.due_date ? date(d.due_date) : <span className="text-muted">—</span>}</Td>
                      <Td>
                        <span className="flex flex-wrap items-center gap-1">
                          <StatusBadge status={d.status} />
                          {d.status === "posted" && <PaymentBadge status={d.payment_status} overdue={d.overdue} />}
                        </span>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
          </div>
        )}
    </RequirePermission>
  );
}
