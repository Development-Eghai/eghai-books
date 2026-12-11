"use client";

import Link from "next/link";
import { useState } from "react";
import { Package, Plus, SearchX, Upload } from "lucide-react";
import { Badge, EmptyState, PageHeader, Pagination, Table, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { useApi } from "@/lib/api";
import type { Item, Page } from "@/lib/books/types";
import { ErrorState } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { formatRate } from "./amount";
import { activeParam, ListSkeleton, STATUS_OPTIONS, type StatusFilter } from "./parts";

const PAGE_SIZE = 25;
export const ITEMS_HREF = "/app/inventory/products";

export function ItemList() {
  return (
    <RequirePermission permission="product:view" what="products and services">
      <Inner />
    </RequirePermission>
  );
}

function Inner() {
  const { can, canEdit } = useWorkspace();
  const mayCreate = can("product:create");
  const canAdd = canEdit("product:create");

  const [text, setText] = useState("");
  const q = useDebounced(text, 300).trim();
  const [kind, setKind] = useState<"" | "product" | "service">("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [page, setPage] = useState(1);

  const { data, error, isValidating, mutate } = useApi<Page<Item>>("/app/items", {
    params: { q: q || undefined, kind: kind || undefined, active: activeParam(status), limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE },
    swr: { keepPreviousData: true },
  });

  const addButton = mayCreate ? (
    canAdd
      ? <>
          <ButtonLink href={`${ITEMS_HREF}/import`} variant="secondary" icon={<Upload size={16} aria-hidden />}>Import from CSV</ButtonLink>
          <ButtonLink href={`${ITEMS_HREF}/new`} icon={<Plus size={16} aria-hidden />}>Add product or service</ButtonLink>
        </>
      : <Button icon={<Plus size={16} aria-hidden />} disabled title="Your subscription is read-only, so new records can't be added.">Add product or service</Button>
  ) : null;
  const filtered = q !== "" || kind !== "";

  return (
    <>
      <PageHeader title="Products & Services" description="The goods and services you sell or buy, with their HSN / SAC code, unit, GST rate and default prices." actions={addButton} />
      <ReadOnlyNotice />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Input type="search" aria-label="Search products and services" placeholder="Search by name, SKU or HSN / SAC" value={text} autoComplete="off"
          className="w-full sm:w-80" onChange={(e) => { setText(e.target.value); setPage(1); }} />
        <Select aria-label="Type" value={kind} className="w-full sm:w-44" onChange={(e) => { setKind(e.target.value as typeof kind); setPage(1); }}>
          <option value="">Products and services</option>
          <option value="product">Products only</option>
          <option value="service">Services only</option>
        </Select>
        <Select aria-label="Status" value={status} className="w-full sm:w-40" onChange={(e) => { setStatus(e.target.value as StatusFilter); setPage(1); }}>
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load your products and services" />
      ) : !data ? (
        <ListSkeleton />
      ) : data.total === 0 ? (
        filtered ? (
          <EmptyState
            icon={<SearchX size={28} aria-hidden />} title="Nothing matches those filters"
            description="Try a different search, or show all types."
            action={<Button variant="secondary" onClick={() => { setText(""); setKind(""); setPage(1); }}>Clear filters</Button>}
          />
        ) : status === "inactive" ? (
          <EmptyState icon={<Package size={28} aria-hidden />} title="No inactive items" description="Items you deactivate show up here." />
        ) : (
          <EmptyState
            icon={<Package size={28} aria-hidden />} title="No products or services yet"
            description={status === "active"
              ? "Items you add appear here. If you deactivated all of them, choose \"All\" in the filter above to see them."
              : "Items you add appear here."}
            action={mayCreate && canAdd ? <ButtonLink href={`${ITEMS_HREF}/new`} icon={<Plus size={16} aria-hidden />}>Add your first item</ButtonLink> : undefined}
          />
        )
      ) : (
        <div className={isValidating ? "opacity-70 transition-opacity" : undefined} aria-busy={isValidating}>
          <TableWrap>
            <Table>
              <thead>
                <tr>
                  <Th>Name</Th><Th>Type</Th><Th>HSN / SAC</Th><Th>Unit</Th><Th align="right">GST rate</Th>
                  <Th align="right">Sale price</Th><Th align="right">Purchase price</Th><Th align="right">In stock</Th><Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((i) => (
                  <tr key={i.id} className={i.is_active ? undefined : "bg-canvas/50 text-muted"}>
                    <Td>
                      <Link href={`${ITEMS_HREF}/${i.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">{i.name}</Link>
                      {(i.sku || i.barcode) && <span className="block text-xs text-muted">{[i.sku && `SKU ${i.sku}`, i.barcode && `Barcode ${i.barcode}`].filter(Boolean).join(" · ")}</span>}
                      {i.stock_group && <span className="block text-xs text-muted">Group: {i.stock_group}</span>}
                    </Td>
                    <Td><Badge tone={i.kind === "service" ? "info" : "neutral"}>{i.kind === "service" ? "Service" : "Product"}</Badge></Td>
                    <Td className="whitespace-nowrap font-mono text-[13px]">{i.hsn_sac ?? <span className="font-sans text-muted">—</span>}</Td>
                    <Td>{i.unit}</Td>
                    <Td align="right" num>{i.gst_rate}%</Td>
                    <Td align="right" num className="whitespace-nowrap">{formatRate(i.sale_price)}</Td>
                    <Td align="right" num className="whitespace-nowrap">{formatRate(i.purchase_price)}</Td>
                    <Td align="right" num className="whitespace-nowrap">
                      {i.kind === "product" && i.stock_qty != null
                        ? <Link href={`/app/inventory/stock/${i.id}`} className={`underline-offset-2 hover:underline ${i.stock_qty.startsWith("-") ? "text-red-700" : "text-ink"}`}>{i.stock_qty} {i.unit}</Link>
                        : <span className="text-muted">—</span>}
                    </Td>
                    <Td>{i.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
          <p className="px-1 text-xs text-muted">Prices are the defaults filled in when you add the item to an invoice or bill. You can change them on each document.</p>
        </div>
      )}
    </>
  );
}
