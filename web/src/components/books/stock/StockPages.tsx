"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Boxes, ClipboardList, Plus, SearchX, Trash2 } from "lucide-react";
import {
  Alert, Badge, Card, CardHeader, DefList, EmptyState, Modal, PageHeader, PageSpinner, Pagination, Stat, Table, TableWrap, Td, Th, useDebounced,
} from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, useApi } from "@/lib/api";
import { date } from "@/lib/format";
import type { Item, Page, StockAdjustment, StockGroupList, StockLedger, StockRow, StockSummary } from "@/lib/books/types";
import { GroupOptions } from "@/components/books/stock/StockGroups";
import { fromPaise, sumPaise } from "@/lib/books/decimal";
import { ErrorState, friendlyError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { invalidate, useWorkspace } from "@/components/app/workspace";
import { ItemPicker, MoneyInput, todayISO } from "@/components/books/shared";
import { fmtMoney, isNegative } from "@/components/books/reports/format";

const STOCK_HREF = "/app/inventory/stock";
const ADJ_HREF = "/app/inventory/adjustments";
const link = "font-medium text-brand-700 underline-offset-2 hover:underline";

function qtyClass(q: string) {
  return q.startsWith("-") ? "text-red-700 font-medium" : undefined;
}

// ================================================================================================ stock summary
export function StockSummaryPage({ asOf, group }: { asOf?: string; group?: string }) {
  return (
    <RequirePermission permission="report_stock:view" what="stock reports">
      <Summary initialAsOf={asOf} initialGroup={group} />
    </RequirePermission>
  );
}

/** Rows in group order with a subtotal per group (products with no group last, under Primary). */
function byGroup(rows: StockRow[]): { group: string; rows: StockRow[]; value: string }[] {
  const map = new Map<string, StockRow[]>();
  for (const r of rows) map.set(r.group ?? "", [...(map.get(r.group ?? "") ?? []), r]);
  return [...map.entries()]
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, undefined, { sensitivity: "base" })))
    .map(([group, rs]) => ({ group, rows: rs, value: fromPaise(sumPaise(rs.map((r) => r.value))) }));
}

function Summary({ initialAsOf, initialGroup }: { initialAsOf?: string; initialGroup?: string }) {
  const { can } = useWorkspace();
  const [group, setGroup] = useState(initialGroup && /^[0-9a-f-]{36}$/i.test(initialGroup) ? initialGroup : "");
  const [split, setSplit] = useState(true);
  const groupsRes = useApi<StockGroupList>(can("product:view") ? "/app/stock/groups" : null);
  const hasGroups = (groupsRes.data?.items.length ?? 0) > 0;
  const [asOf, setAsOf] = useState(initialAsOf && /^\d{4}-\d{2}-\d{2}$/.test(initialAsOf) ? initialAsOf : todayISO());
  const [text, setText] = useState("");
  const q = useDebounced(text, 300).trim();
  const [lowOnly, setLowOnly] = useState(false);
  const { data, error, isValidating, mutate } = useApi<StockSummary>("/app/stock/summary", {
    params: { as_of: asOf || undefined, q: q || undefined, only: lowOnly ? "low" : undefined, group_id: group || undefined },
    swr: { keepPreviousData: true },
  });
  const grouped = hasGroups && split && data ? byGroup(data.rows) : null;
  const row = (r: StockRow, indent = false) => (
    <tr key={r.item_id}>
      <Td className={indent ? "pl-8" : undefined}>
        <Link href={`${STOCK_HREF}/${r.item_id}`} className={link}>{r.name}</Link>
        {r.sku && <span className="block text-xs text-muted">SKU {r.sku}</span>}
      </Td>
      <Td align="right" num className={qtyClass(r.quantity)}>{r.quantity} {r.unit}</Td>
      <Td align="right" num>{fmtMoney(r.average_cost)}</Td>
      <Td align="right" num className={isNegative(r.value) ? "text-red-700" : undefined}>{fmtMoney(r.value)}</Td>
      <Td align="right" num>{r.reorder_level ?? <span className="text-muted">—</span>}</Td>
      <Td>
        {r.negative ? <Badge tone="danger">Negative</Badge> : r.low ? <Badge tone="warning">Reorder</Badge> : <Badge tone="success">OK</Badge>}
        {!r.is_active && <Badge className="ml-1">Inactive</Badge>}
      </Td>
    </tr>
  );

  return (
    <>
      <PageHeader
        title="Stock Summary" description="How much of each product you hold and what it is worth, at weighted average cost."
        actions={can("stock:create") ? <ButtonLink href={`${ADJ_HREF}/new`} variant="secondary" icon={<ClipboardList size={16} aria-hidden />}>Adjust stock</ButtonLink> : undefined}
      />
      <div className="mb-4 flex flex-wrap items-end gap-3 no-print">
        <Input type="date" label="As of" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="w-full sm:w-44" />
        <Input type="search" aria-label="Search products" placeholder="Search by name or SKU" value={text} autoComplete="off"
          className="w-full sm:w-72" onChange={(e) => setText(e.target.value)} />
        {hasGroups && (
          <Select label="Stock group" value={group} onChange={(e) => setGroup(e.target.value)} className="w-full sm:w-56">
            <GroupOptions groups={groupsRes.data!.items} primaryLabel="All groups" />
          </Select>
        )}
        <Checkbox label="Only low or negative stock" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
        {hasGroups && <Checkbox label="Subtotal by group" checked={split} onChange={(e) => setSplit(e.target.checked)} />}
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load the stock summary" />
      ) : !data ? (
        <PageSpinner label="Loading stock…" />
      ) : (
        <div className={isValidating ? "space-y-4 opacity-70 transition-opacity" : "space-y-4"} aria-busy={isValidating}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label={data.group ? `Stock value · ${data.group.name}` : "Stock value"} value={fmtMoney(data.total_value)}
              hint={data.group ? `As of ${date(data.as_of)}, including sub-groups` : `As of ${date(data.as_of)}`} />
            <Stat label="At or below reorder level" value={String(data.low_count)} tone={data.low_count ? "warning" : undefined} />
            <Stat label="Negative stock" value={String(data.negative_count)} tone={data.negative_count ? "danger" : undefined} hint="Sold more than recorded" />
          </div>
          {data.negative_count > 0 && (
            <Alert tone="warning" title="Some products show negative stock">
              More was sold than was bought or entered as opening stock. Record the missing purchase bill, or enter opening stock under
              {" "}<Link href={`${ADJ_HREF}/new`} className={link}>Stock adjustments</Link>, so quantities and values are right.
            </Alert>
          )}
          {data.rows.length === 0 ? (
            q || lowOnly || group ? (
              <EmptyState icon={<SearchX size={28} aria-hidden />} title="Nothing matches" description="Try a different search or group, or show all products."
                action={<Button variant="secondary" onClick={() => { setText(""); setLowOnly(false); setGroup(""); }}>Clear filters</Button>} />
            ) : (
              <EmptyState icon={<Boxes size={28} aria-hidden />} title="No products yet"
                description="Add products (not services) and post purchase bills, or enter opening stock, to see stock here."
                action={<ButtonLink href="/app/inventory/products/new" icon={<Plus size={16} aria-hidden />}>Add a product</ButtonLink>} />
            )
          ) : (
            <TableWrap>
              <Table>
                <caption className="sr-only">Stock as of {date(data.as_of)}</caption>
                <thead>
                  <tr><Th>Product</Th><Th align="right">Quantity</Th><Th align="right">Average cost</Th><Th align="right">Value</Th><Th align="right">Reorder level</Th><Th>Status</Th></tr>
                </thead>
                {grouped ? grouped.map((sec) => (
                  <tbody key={sec.group || "-"}>
                    <tr className="bg-canvas">
                      <th scope="rowgroup" className="border-b border-line px-3 py-2 text-left text-sm font-semibold text-ink">{sec.group || "Primary (no group)"}</th>
                      <Td /><Td />
                      <Td align="right" num className="font-semibold">{fmtMoney(sec.value)}</Td>
                      <Td /><Td />
                    </tr>
                    {sec.rows.map((r) => row(r, true))}
                  </tbody>
                )) : <tbody>{data.rows.map((r) => row(r))}</tbody>}
                <tfoot>
                  <tr className="font-semibold"><Td>Total</Td><Td /><Td /><Td align="right" num>{fmtMoney(data.total_value)}</Td><Td /><Td /></tr>
                </tfoot>
              </Table>
            </TableWrap>
          )}
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted">{data.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}
    </>
  );
}

// ================================================================================================ item ledger
export function StockItemPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="report_stock:view" what="stock reports">
      <ItemLedger id={id} />
    </RequirePermission>
  );
}

function docHref(d: StockLedger["rows"][number]["document"]): string {
  if (d.type === "adjustment") return `${ADJ_HREF}/${d.id}`;
  if (d.note_kind === "credit_note") return `/app/sales/credit-notes/${d.id}`;
  if (d.note_kind === "debit_note") return `/app/purchase/debit-notes/${d.id}`;
  return d.direction === "sale" ? `/app/sales/invoices/${d.id}` : `/app/purchase/bills/${d.id}`;
}

function ItemLedger({ id }: { id: string }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data, error, isLoading, mutate } = useApi<StockLedger>(`/app/stock/items/${id}/ledger`, {
    params: { date_from: from || undefined, date_to: to || undefined }, swr: { keepPreviousData: true },
  });
  if (error) {
    if (error.status === 404) return <EmptyState title="Product not found" description="It may be a service, or the link is wrong." action={<ButtonLink href={STOCK_HREF} variant="secondary">Back to stock summary</ButtonLink>} />;
    return <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load the stock movements" />;
  }
  if (isLoading || !data) return <PageSpinner label="Loading stock movements…" />;
  const u = data.item.unit;
  return (
    <>
      <Link href={STOCK_HREF} className="text-sm font-medium text-brand-700 hover:underline no-print">← Stock Summary</Link>
      <PageHeader title={data.item.name} description={`Stock movements from ${date(data.from)} to ${date(data.to)}`}
        actions={<ButtonLink href={`/app/inventory/products/${data.item.id}`} variant="secondary">Product details</ButtonLink>} />
      <div className="mb-4 flex flex-wrap items-end gap-3 no-print">
        <Input type="date" label="From" value={from || data.from} onChange={(e) => setFrom(e.target.value)} className="w-full sm:w-44" />
        <Input type="date" label="To" value={to || data.to} onChange={(e) => setTo(e.target.value)} className="w-full sm:w-44" />
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Stat label="Opening" value={`${data.opening.quantity} ${u}`} hint={fmtMoney(data.opening.value)} />
        <Stat label="In / out in period" value={`+${data.totals.qty_in} / −${data.totals.qty_out}`} />
        <Stat label="Closing" value={`${data.closing.quantity} ${u}`} hint={`${fmtMoney(data.closing.value)} · avg ${fmtMoney(data.closing.average_cost)}`}
          tone={data.closing.quantity.startsWith("-") ? "danger" : undefined} />
      </div>
      {data.rows.length === 0 ? (
        <EmptyState icon={<Boxes size={28} aria-hidden />} title="No stock movements in this period"
          description="Stock moves when purchase bills, sales invoices, returns or stock adjustments for this product are posted." />
      ) : (
        <TableWrap>
          <Table>
            <caption className="sr-only">Stock movements of {data.item.name}</caption>
            <thead>
              <tr><Th>Date</Th><Th>Document</Th><Th align="right">In</Th><Th align="right">Out</Th><Th align="right">Cost / unit</Th><Th align="right">Balance</Th><Th align="right">Value</Th></tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => (
                <tr key={i}>
                  <Td className="whitespace-nowrap">{date(r.date)}</Td>
                  <Td>
                    <Link href={docHref(r.document)} className={link}>{r.document.number ?? "—"}</Link>
                    <span className="block text-xs text-muted">{r.document.label}{r.document.party ? ` · ${r.document.party}` : ""}</span>
                  </Td>
                  <Td align="right" num>{r.qty_in !== "0" ? r.qty_in : ""}</Td>
                  <Td align="right" num>{r.qty_out !== "0" ? r.qty_out : ""}</Td>
                  <Td align="right" num>{fmtMoney(r.unit_cost)}</Td>
                  <Td align="right" num className={qtyClass(r.balance_qty)}>{r.balance_qty}</Td>
                  <Td align="right" num>{fmtMoney(r.balance_value)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}

// ================================================================================================ adjustments: list
const KIND_LABEL = { opening: "Opening stock", adjustment: "Adjustment" } as const;

export function AdjustmentListPage() {
  return (
    <RequirePermission permission="stock:view" what="stock adjustments">
      <AdjList />
    </RequirePermission>
  );
}

function AdjList() {
  const { can, canEdit } = useWorkspace();
  const [page, setPage] = useState(1);
  const size = 25;
  const { data, error, mutate } = useApi<Page<StockAdjustment>>("/app/stock/adjustments", {
    params: { limit: size, offset: (page - 1) * size }, swr: { keepPreviousData: true },
  });
  const add = can("stock:create") ? (
    canEdit("stock:create")
      ? <ButtonLink href={`${ADJ_HREF}/new`} icon={<Plus size={16} aria-hidden />}>New adjustment</ButtonLink>
      : <Button icon={<Plus size={16} aria-hidden />} disabled title="Your subscription is read-only.">New adjustment</Button>
  ) : null;
  return (
    <>
      <PageHeader title="Stock Adjustments" description="Opening stock, and corrections for damage, loss or a physical count. Purchases and sales move stock on their own." actions={add} />
      <ReadOnlyNotice />
      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load stock adjustments" />
      ) : !data ? (
        <PageSpinner label="Loading…" />
      ) : data.total === 0 ? (
        <EmptyState icon={<ClipboardList size={28} aria-hidden />} title="No stock adjustments yet"
          description="Start by entering the opening stock you already hold. Later, record damage, loss or stock-count differences here."
          action={add && canEdit("stock:create") ? <ButtonLink href={`${ADJ_HREF}/new?kind=opening`} icon={<Plus size={16} aria-hidden />}>Enter opening stock</ButtonLink> : undefined} />
      ) : (
        <>
          <TableWrap>
            <Table>
              <thead><tr><Th>Number</Th><Th>Date</Th><Th>Type</Th><Th>Reason</Th><Th align="right">Products</Th><Th>Status</Th></tr></thead>
              <tbody>
                {data.items.map((a) => (
                  <tr key={a.id} className={a.status === "cancelled" ? "text-muted" : undefined}>
                    <Td><Link href={`${ADJ_HREF}/${a.id}`} className={link}>{a.number}</Link></Td>
                    <Td className="whitespace-nowrap">{date(a.date)}</Td>
                    <Td>{KIND_LABEL[a.kind]}</Td>
                    <Td className="max-w-xs truncate">{a.reason}</Td>
                    <Td align="right" num>{a.line_count ?? ""}</Td>
                    <Td>{a.status === "posted" ? <Badge tone="success">Posted</Badge> : <Badge tone="danger">Cancelled</Badge>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <Pagination page={page} pageSize={size} total={data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}

// ================================================================================================ adjustments: new
interface LineState { key: number; item: Item | null; direction: "in" | "out"; quantity: string; unit_cost: string }
let lineKey = 1;
const newLine = (): LineState => ({ key: lineKey++, item: null, direction: "in", quantity: "", unit_cost: "" });

export function AdjustmentNewPage({ kind }: { kind?: string }) {
  return (
    <RequirePermission permission="stock:create" what="adjusting stock">
      <AdjForm initialKind={kind === "opening" ? "opening" : "adjustment"} />
    </RequirePermission>
  );
}

function AdjForm({ initialKind }: { initialKind: "opening" | "adjustment" }) {
  const router = useRouter();
  const toast = useToast();
  const { canEdit } = useWorkspace();
  const editable = canEdit("stock:create");
  const [kind, setKind] = useState(initialKind);
  const [day, setDay] = useState(todayISO());
  const [reason, setReason] = useState(initialKind === "opening" ? "Opening stock" : "");
  const [lines, setLines] = useState<LineState[]>([newLine()]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const setLine = (k: number, patch: Partial<LineState>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  async function save() {
    setFormError(null);
    setFields({});
    const local: Record<string, string> = {};
    if (reason.trim().length < 2) local.reason = "Enter a reason (at least 2 characters).";
    lines.forEach((l, n) => {
      if (!l.item) local[`lines.${n}.item_id`] = "Choose a product.";
      if (!l.quantity || Number(l.quantity) <= 0) local[`lines.${n}.quantity`] = "Enter a quantity above zero.";
      if (kind === "opening" && !l.unit_cost) local[`lines.${n}.unit_cost`] = "Enter the cost per unit.";
    });
    if (Object.keys(local).length) { setFields(local); setFormError("Please correct the highlighted fields."); return; }
    setBusy(true);
    try {
      const saved = await post<StockAdjustment>("/app/stock/adjustments", {
        adjustment_date: day, kind, reason: reason.trim(),
        lines: lines.map((l) => ({
          item_id: l.item!.id, direction: kind === "opening" ? "in" : l.direction, quantity: l.quantity,
          unit_cost: (kind === "opening" || l.direction === "in") && l.unit_cost ? l.unit_cost : null,
        })),
      });
      void invalidate("/app/stock");
      void invalidate("/app/items");
      toast.success(`Stock adjustment ${saved.number} posted.`);
      router.push(`${ADJ_HREF}/${saved.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.fields && Object.keys(e.fields).length) {
        setFields(e.fields);
        setFormError(Object.entries(e.fields).filter(([k]) => !/^lines\.\d+\./.test(k) && k !== "reason" && k !== "adjustment_date").map(([, m]) => m).join(" ") || "Please correct the highlighted fields.");
      } else setFormError(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Link href={ADJ_HREF} className="text-sm font-medium text-brand-700 hover:underline">← Stock Adjustments</Link>
      <PageHeader title={kind === "opening" ? "Enter opening stock" : "Adjust stock"}
        description={kind === "opening"
          ? "The stock you already held when you started using eGhai Books, with what it cost you. It is shown as stock brought into the business, not as profit."
          : "Record damage, loss, theft or a stock-count difference. A reduction is valued at average cost and lowers your profit."} />
      <ReadOnlyNotice />
      <fieldset disabled={!editable || busy} className="space-y-6">
        {formError && <Alert tone="danger">{formError}</Alert>}
        <Card>
          <div className="grid gap-4 sm:grid-cols-3">
            <Select label="Type" value={kind} onChange={(e) => { const k = e.target.value as typeof kind; setKind(k); if (k === "opening" && !reason) setReason("Opening stock"); }}>
              <option value="opening">Opening stock</option>
              <option value="adjustment">Adjustment (increase or reduce)</option>
            </Select>
            <Input type="date" label="Date" required value={day} onChange={(e) => setDay(e.target.value)} error={fields.adjustment_date} />
            <Input label="Reason" required value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} error={fields.reason}
              placeholder={kind === "opening" ? "Opening stock" : "e.g. Water damage, stock count"} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Products" description="Services have no stock, so only products can be picked." />
          <div className="space-y-4">
            {lines.map((l, n) => (
              <div key={l.key} className="grid gap-3 rounded-lg border border-line-soft p-3 sm:grid-cols-12 sm:items-start">
                <ItemPicker className="sm:col-span-4" label="Product" value={l.item} error={fields[`lines.${n}.item_id`]}
                  onChange={(i) => setLine(l.key, { item: i, unit_cost: l.unit_cost || (i?.purchase_price && Number(i.purchase_price) > 0 ? i.purchase_price : "") })} />
                {kind === "adjustment" ? (
                  <Select className="sm:col-span-2" label="Change" value={l.direction} error={fields[`lines.${n}.direction`]}
                    onChange={(e) => setLine(l.key, { direction: e.target.value as "in" | "out" })}>
                    <option value="out">Reduce</option>
                    <option value="in">Increase</option>
                  </Select>
                ) : <div className="hidden sm:col-span-2 sm:block" />}
                <MoneyInput className="sm:col-span-2" label={`Quantity${l.item ? ` (${l.item.unit})` : ""}`} decimals={4} placeholder="0" value={l.quantity}
                  onChange={(v) => setLine(l.key, { quantity: v })} error={fields[`lines.${n}.quantity`]} />
                {(kind === "opening" || l.direction === "in") ? (
                  <MoneyInput className="sm:col-span-3" label={kind === "opening" ? "Cost per unit (₹)" : "Cost per unit (₹, optional)"} decimals={4} value={l.unit_cost}
                    onChange={(v) => setLine(l.key, { unit_cost: v })} error={fields[`lines.${n}.unit_cost`]}
                    hint={kind === "opening" ? "Before GST." : "Empty = average cost."} />
                ) : <p className="pt-7 text-xs text-muted sm:col-span-3">Valued at average cost.</p>}
                <div className="flex sm:col-span-1 sm:justify-end sm:pt-6">
                  <Button variant="ghost" aria-label="Remove this product" disabled={lines.length === 1}
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} icon={<Trash2 size={16} aria-hidden />} />
                </div>
              </div>
            ))}
            <Button variant="secondary" icon={<Plus size={16} aria-hidden />} onClick={() => setLines((ls) => [...ls, newLine()])}
              disabled={lines.length >= 200}>Add another product</Button>
          </div>
        </Card>
      </fieldset>
      <div className="sticky bottom-0 z-10 -mx-3 mt-6 flex items-center justify-end gap-3 border-t border-line bg-white/95 px-3 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
        <ButtonLink href={ADJ_HREF} variant="secondary">Cancel</ButtonLink>
        {editable && <Button loading={busy} onClick={() => void save()}>Post adjustment</Button>}
      </div>
    </>
  );
}

// ================================================================================================ adjustments: detail
export function AdjustmentDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="stock:view" what="stock adjustments">
      <AdjDetail id={id} />
    </RequirePermission>
  );
}

function AdjDetail({ id }: { id: string }) {
  const toast = useToast();
  const { can, canEdit } = useWorkspace();
  const { data, error, isLoading, mutate } = useApi<StockAdjustment>(`/app/stock/adjustments/${id}`);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  if (error) {
    if (error.status === 404) return <EmptyState title="Stock adjustment not found" action={<ButtonLink href={ADJ_HREF} variant="secondary">Back to stock adjustments</ButtonLink>} />;
    return <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load this stock adjustment" />;
  }
  if (isLoading || !data) return <PageSpinner label="Loading…" />;

  async function cancel() {
    setCancelError(null);
    if (reason.trim().length < 5) { setCancelError("Enter a reason of at least 5 characters."); return; }
    setBusy(true);
    try {
      const updated = await post<StockAdjustment>(`/app/stock/adjustments/${id}/cancel`, { reason: reason.trim() });
      void mutate(updated, { revalidate: false });
      void invalidate("/app/stock");
      void invalidate("/app/items");
      setOpen(false);
      toast.success("Stock adjustment cancelled. The quantities have been put back.");
    } catch (e) {
      setCancelError(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  const mayCancel = data.status === "posted" && can("stock:cancel") && canEdit("stock:cancel");
  return (
    <>
      <Link href={ADJ_HREF} className="text-sm font-medium text-brand-700 hover:underline no-print">← Stock Adjustments</Link>
      <PageHeader title={`${KIND_LABEL[data.kind]} ${data.number}`}
        actions={mayCancel ? <Button variant="danger" onClick={() => setOpen(true)}>Cancel adjustment</Button> : undefined} />
      {data.status === "cancelled" && (
        <Alert tone="warning" className="mb-4" title="Cancelled">
          {data.cancel_reason}{data.cancelled_at ? ` (${date(data.cancelled_at)})` : ""}. Its quantities were reversed; the record is kept.
        </Alert>
      )}
      <Card className="mb-4">
        <DefList items={[
          { label: "Date", value: date(data.date) },
          { label: "Type", value: KIND_LABEL[data.kind] },
          { label: "Reason", value: data.reason },
          { label: "Status", value: data.status === "posted" ? <Badge tone="success">Posted</Badge> : <Badge tone="danger">Cancelled</Badge> },
        ]} />
      </Card>
      <TableWrap>
        <Table>
          <thead><tr><Th>Product</Th><Th>Change</Th><Th align="right">Quantity</Th><Th align="right">Cost / unit</Th><Th align="right">Value</Th></tr></thead>
          <tbody>
            {(data.lines ?? []).map((l) => (
              <tr key={l.item_id}>
                <Td><Link href={`${STOCK_HREF}/${l.item_id}`} className={link}>{l.item_name}</Link></Td>
                <Td>{l.direction === "in" ? <Badge tone="success">Increase</Badge> : <Badge tone="warning">Reduce</Badge>}</Td>
                <Td align="right" num>{l.quantity} {l.unit}</Td>
                <Td align="right" num>{l.unit_cost != null ? fmtMoney(l.unit_cost) : <span className="text-xs text-muted">average cost</span>}</Td>
                <Td align="right" num>{l.value != null ? fmtMoney(l.value) : <span className="text-muted">—</span>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableWrap>
      <Modal open={open} onClose={() => setOpen(false)} title={`Cancel ${data.number}?`} size="sm"
        description="The quantities are reversed on the same date. The adjustment stays on record as cancelled."
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Keep it</Button><Button variant="danger" loading={busy} onClick={() => void cancel()}>Cancel adjustment</Button></>}>
        {cancelError && <Alert tone="danger" className="mb-3">{cancelError}</Alert>}
        <Textarea label="Reason" required value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} hint="At least 5 characters. Kept in the audit log." />
      </Modal>
    </>
  );
}
