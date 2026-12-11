"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Power } from "lucide-react";
import { Alert, Badge, Card, CardHeader, EmptyState, PageHeader, PageSpinner, Skeleton } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox, Input, RadioGroup, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, put, useApi } from "@/lib/api";
import { COMMON_GST_RATES, type Item, type StockGroupList, type Unit } from "@/lib/books/types";
import { GroupOptions } from "@/components/books/stock/StockGroups";
import { ErrorState, friendlyError, useReportError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { invalidate, useWorkspace } from "@/components/app/workspace";
import { DeleteToBin } from "@/components/app/DeleteToBin";
import { MoneyInput } from "@/components/books/shared";
import { amountError, amountOrNull, orNull, rateError, trimDecimal } from "./amount";
import { ITEMS_HREF } from "./ItemList";

// Mirrors backend/app/schemas/books.py::ItemIn and services/masters.py::_check_item (the server stays authoritative).
const HSN_RE = /^\d{4}(\d{2}(\d{2})?)?$/;
const OTHER = "other";
const max = (n: number) => `Use at most ${n} characters.`;
const PRICE = { decimals: 4, maxInt: 12 } as const;
const PRICE_MSG = "Enter a price with at most 4 decimal places.";

const schema = z.object({
  name: z.string().trim().min(2, "Enter the name (at least 2 characters).").max(200, max(200)),
  sku: z.string().trim().max(60, max(60)),
  barcode: z.string().trim().max(64, max(64)).regex(/^[\x21-\x7E]*$/, "Letters, digits or symbols only, without spaces."),
  kind: z.enum(["product", "service"]),
  hsn_sac: z.string().trim(),
  unit: z.string().min(1, "Choose a unit."),
  gst_choice: z.string().min(1, "Choose a GST rate."),
  gst_other: z.string(),
  sale_price: z.string().refine((v) => amountError(v, PRICE) === null, PRICE_MSG),
  purchase_price: z.string().refine((v) => amountError(v, PRICE) === null, PRICE_MSG),
  price_includes_tax: z.boolean(),
  description: z.string().trim().max(2000, max(2000)),
  reorder_level: z.string().refine((v) => amountError(v, PRICE) === null, "Enter a quantity with at most 4 decimal places."),
  stock_group_id: z.string(),
}).superRefine((v, ctx) => {
  if (v.hsn_sac !== "") {
    if (!HSN_RE.test(v.hsn_sac)) ctx.addIssue({ code: "custom", path: ["hsn_sac"], message: "HSN / SAC must be 4, 6 or 8 digits." });
    else if (v.kind === "service" && !v.hsn_sac.startsWith("99")) ctx.addIssue({ code: "custom", path: ["hsn_sac"], message: "Services use SAC codes, which start with 99." });
  }
  if (v.gst_choice === OTHER) {
    const m = rateError(v.gst_other);
    if (m) ctx.addIssue({ code: "custom", path: ["gst_other"], message: m });
  }
});
type Values = z.infer<typeof schema>;

const FIELDS = ["name", "sku", "barcode", "kind", "hsn_sac", "unit", "gst_choice", "gst_other", "sale_price", "purchase_price", "price_includes_tax", "description", "reorder_level", "stock_group_id"] as const satisfies readonly (keyof Values)[];

function blank(): Values {
  return { name: "", sku: "", barcode: "", kind: "product", hsn_sac: "", unit: "Nos", gst_choice: "", gst_other: "", sale_price: "", purchase_price: "", price_includes_tax: false, description: "", reorder_level: "", stock_group_id: "" };
}

function toValues(i: Item): Values {
  const rate = trimDecimal(i.gst_rate);
  const common = COMMON_GST_RATES.includes(rate);
  return {
    name: i.name, sku: i.sku ?? "", barcode: i.barcode ?? "", kind: i.kind, hsn_sac: i.hsn_sac ?? "", unit: i.unit, gst_choice: common ? rate : OTHER, gst_other: common ? "" : rate,
    sale_price: i.sale_price, purchase_price: i.purchase_price, price_includes_tax: i.price_includes_tax, description: i.description ?? "",
    reorder_level: i.reorder_level ?? "", stock_group_id: i.stock_group_id ?? "",
  };
}

// ------------------------------------------------------------------------------------------------ pages
export function ItemNewPage() {
  return (
    <RequirePermission permission="product:create" what="adding products and services">
      <PageHeader title="Add product or service" description="Items you add here can be picked on invoices and bills, with their HSN / SAC, GST rate and default price filled in." />
      <ReadOnlyNotice />
      <ItemForm />
    </RequirePermission>
  );
}

export function ItemDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="product:view" what="products and services">
      <Loader id={id} />
    </RequirePermission>
  );
}

function Loader({ id }: { id: string }) {
  const { data, error, isLoading, mutate } = useApi<Item>(`/app/items/${id}`);
  if (error) {
    if (error.status === 404) {
      return <EmptyState title="Item not found" description="It may have been removed, or the link is wrong." action={<ButtonLink href={ITEMS_HREF} variant="secondary">Back to products and services</ButtonLink>} />;
    }
    return <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load this item" />;
  }
  if (isLoading || !data) return <PageSpinner label="Loading item…" />;
  return <Detail item={data} onChange={(i) => void mutate(i, { revalidate: false })} />;
}

function Detail({ item, onChange }: { item: Item; onChange: (i: Item) => void }) {
  const toast = useToast();
  const report = useReportError();
  const { can, canEdit } = useWorkspace();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const editable = canEdit("product:edit");

  async function setActive(next: boolean) {
    setBusy(true);
    try {
      const updated = await post<Item>(`/app/items/${item.id}/active`, { is_active: next });
      onChange(updated);
      void invalidate("/app/items");
      toast.success(next ? "Item activated." : "Item deactivated. It no longer appears when you pick an item.");
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={ITEMS_HREF} className="text-sm font-medium text-brand-700 hover:underline">← Products & Services</Link>
          <h1 className="mt-1 break-words text-xl font-semibold text-ink sm:text-2xl">{item.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={item.kind === "service" ? "info" : "neutral"}>{item.kind === "service" ? "Service" : "Product"}</Badge>
            {item.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
          </div>
        </div>
        {can("product:edit") && editable && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" loading={busy} icon={<Power size={15} aria-hidden />} onClick={() => void setActive(!item.is_active)}>
              {item.is_active ? "Deactivate" : "Activate"}
            </Button>
            <DeleteToBin path={`/app/items/${item.id}`} noun={item.kind === "service" ? "service" : "product"} name={item.name}
              onDeleted={async () => { await invalidate("/app/items", "/app/stock"); router.push(ITEMS_HREF); }}>
              <p>Only an item that is not used on any invoice, bill, quotation or stock entry (drafts included) can be deleted. Otherwise deactivate it.</p>
            </DeleteToBin>
          </div>
        )}
      </div>
      <ReadOnlyNotice />
      {!can("product:edit") && <Alert tone="info" className="mb-4">Your role can view items but not change them.</Alert>}
      {!item.is_active && (
        <Alert tone="warning" className="mb-4" title="This item is inactive">It can&apos;t be picked on new invoices or bills. Existing documents are not affected.</Alert>
      )}
      {item.kind === "product" && can("report_stock:view") && (
        <p className="mb-4 text-sm">
          <Link href={`/app/inventory/stock/${item.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">View stock movements of this product →</Link>
        </p>
      )}
      <ItemForm key={item.id} item={item} onSaved={onChange} />
    </>
  );
}

// ------------------------------------------------------------------------------------------------ the form
export function ItemForm({ item, onSaved }: { item?: Item; onSaved?: (i: Item) => void }) {
  const router = useRouter();
  const toast = useToast();
  const { canEdit } = useWorkspace();
  const editing = !!item;
  const editable = canEdit(editing ? "product:edit" : "product:create");
  const units = useApi<{ items: Unit[] }>("/app/units");
  const groups = useApi<StockGroupList>("/app/stock/groups");
  const [formError, setFormError] = useState<string | null>(null);

  const { register, handleSubmit, control, watch, reset, setError, setFocus, formState: { errors, isSubmitting, isDirty } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: item ? toValues(item) : blank(),
  });
  const kind = watch("kind");
  const choice = watch("gst_choice");
  const err = (k: keyof Values) => errors[k]?.message;

  if (units.error) return <ErrorState error={units.error} onRetry={() => void units.mutate()} title="We couldn't load the units of measure" />;
  if (!units.data) return <div className="space-y-4" aria-busy="true" aria-label="Loading form"><Skeleton className="h-64" /><Skeleton className="h-40" /></div>;
  const unitList = units.data.items.some((u) => u.symbol === item?.unit) || !item ? units.data.items : [{ symbol: item.unit, name: item.unit, uqc: "", decimals: 0 }, ...units.data.items];

  async function onSubmit(v: Values) {
    setFormError(null);
    const body = {
      name: v.name.trim(),
      sku: orNull(v.sku),
      barcode: orNull(v.barcode),
      kind: v.kind,
      hsn_sac: orNull(v.hsn_sac),
      unit: v.unit,
      gst_rate: v.gst_choice === OTHER ? trimDecimal(v.gst_other) : v.gst_choice,
      sale_price: amountOrNull(v.sale_price) ?? "0",
      purchase_price: amountOrNull(v.purchase_price) ?? "0",
      price_includes_tax: v.price_includes_tax,
      description: orNull(v.description),
      reorder_level: v.kind === "product" ? amountOrNull(v.reorder_level) : null,
      stock_group_id: v.kind === "product" ? v.stock_group_id || null : null,
    };
    try {
      const saved = editing && item ? await put<Item>(`/app/items/${item.id}`, body) : await post<Item>("/app/items", body);
      void invalidate("/app/items");
      toast.success(editing ? "Item saved." : "Item added.");
      if (editing) { reset(toValues(saved)); onSaved?.(saved); }
      else router.push(ITEMS_HREF);
    } catch (e) {
      // The server calls the GST rate `gst_rate`; on this form it is the dropdown or, for "Other", the number box.
      const fields = e instanceof ApiError ? { ...e.fields } : {};
      const rateTarget: keyof Values = v.gst_choice === OTHER ? "gst_other" : "gst_choice";
      const rest: string[] = [];
      let first: keyof Values | undefined;
      for (const [k, msg] of Object.entries(fields)) {
        const name = (k === "gst_rate" ? rateTarget : k) as keyof Values;
        if ((FIELDS as readonly string[]).includes(name)) { setError(name, { message: msg }); first ??= name; } else rest.push(msg);
      }
      setFormError(rest.length ? rest.join(" ") : first ? "Please correct the highlighted fields." : friendlyError(e).message);
      // the fieldset is disabled while submitting, so move focus once it is enabled again
      if (first) setTimeout(() => setFocus(first), 50);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <fieldset disabled={!editable || isSubmitting} className="space-y-6">
        <legend className="sr-only">{editing ? "Edit item" : "New item"}</legend>
        {formError && <Alert tone="danger">{formError}</Alert>}

        <Card>
          <CardHeader title="Item details" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller name="kind" control={control} render={({ field }) => (
              <RadioGroup<"product" | "service">
                className="sm:col-span-2" name="kind" label="Type" value={field.value} error={err("kind")} onChange={field.onChange}
                options={[
                  { value: "product", label: "Product", hint: "Goods you buy or sell." },
                  { value: "service", label: "Service", hint: "Work or services you provide." },
                ]}
              />
            )} />
            <Input label="Name" required autoComplete="off" className="sm:col-span-2" error={err("name")} hint="Must be unique among your items." {...register("name")} />
            <Input label="SKU" autoComplete="off" error={err("sku")} hint="Optional. Your own code for this item. Must be unique if used." {...register("sku")} />
            <Input label="Barcode" autoComplete="off" spellCheck={false} className="[&_input]:font-mono" error={err("barcode")}
              hint="Optional. Click here and scan the product's barcode (EAN/UPC or your own label), or type it."
              onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); /* scanners press Enter after the code */ }} {...register("barcode")} />
            <Input label="HSN / SAC code" inputMode="numeric" maxLength={8} autoComplete="off" className="[&_input]:font-mono" error={err("hsn_sac")}
              hint={kind === "service" ? "Services use a SAC code starting with 99. 4, 6 or 8 digits." : "HSN code for goods. 4, 6 or 8 digits."} {...register("hsn_sac")} />
            <Select label="Unit" required error={err("unit")} {...register("unit")}>
              {unitList.map((u) => <option key={u.symbol} value={u.symbol}>{u.symbol} - {u.name}</option>)}
            </Select>
            <Select label="GST rate" required error={err("gst_choice")} {...register("gst_choice")}>
              <option value="">Choose a rate…</option>
              {COMMON_GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
              <option value={OTHER}>Other rate…</option>
            </Select>
            {choice === OTHER && (
              <Input label="Other GST rate (%)" required inputMode="decimal" autoComplete="off" stepper={{ decimals: 3, max: 100 }} error={err("gst_other")} hint="A number from 0 to 100, like 2.5." {...register("gst_other")} />
            )}
            <p className="text-sm text-muted sm:col-span-2">Rates are your choice - check the correct rate and HSN/SAC for your goods or services with your tax adviser.</p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Default prices" description="Filled in when you add this item to an invoice or bill. You can change the price on each document." />
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller name="sale_price" control={control} render={({ field }) => (
              <MoneyInput label="Sale price (₹)" decimals={4} value={field.value} onChange={field.onChange} error={err("sale_price")} hint="Per unit. Up to 4 decimal places." />
            )} />
            <Controller name="purchase_price" control={control} render={({ field }) => (
              <MoneyInput label="Purchase price (₹)" decimals={4} value={field.value} onChange={field.onChange} error={err("purchase_price")} hint="Per unit. Up to 4 decimal places." />
            )} />
            <Checkbox className="sm:col-span-2" label="Price includes GST" hint="Tick this if the prices above already include GST. Leave it unticked if GST is added on top." error={err("price_includes_tax")} {...register("price_includes_tax")} />
          </div>
        </Card>

        {kind === "product" && (
          <Card>
            <CardHeader title="Stock" description="Stock moves automatically when you post purchase bills, sales invoices and returns. Enter opening stock under Inventory → Stock adjustments." />
            <div className="grid gap-4 sm:grid-cols-2">
              <Controller name="reorder_level" control={control} render={({ field }) => (
                <MoneyInput label="Reorder level" decimals={4} value={field.value} onChange={field.onChange} error={err("reorder_level")}
                  hint="Optional. The stock summary flags this product when the quantity falls to this level or below." />
              )} />
              {groups.data && (
                <Select label="Stock group" error={err("stock_group_id")} {...register("stock_group_id")}
                  hint={<>Optional. For group-wise stock totals. <Link href="/app/inventory/groups" className="font-medium text-brand-700 underline-offset-2 hover:underline">Manage stock groups</Link></>}>
                  <GroupOptions groups={groups.data.items} />
                </Select>
              )}
            </div>
          </Card>
        )}

        <Card>
          <CardHeader title="Description" />
          <Textarea label="Description" error={err("description")} hint="Optional. Up to 2000 characters." {...register("description")} />
        </Card>
      </fieldset>

      <div className="sticky bottom-0 z-10 -mx-3 mt-6 flex items-center justify-end gap-3 border-t border-line bg-white/95 px-3 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
        {editing && editable && <span className="mr-auto text-sm text-muted" aria-live="polite">{isDirty ? "You have unsaved changes." : ""}</span>}
        <Link href={ITEMS_HREF} className="inline-flex h-10 items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-medium text-ink hover:bg-canvas">{editing ? "Back" : "Cancel"}</Link>
        {editable && <Button type="submit" loading={isSubmitting} disabled={editing && !isDirty}>{editing ? "Save changes" : "Save item"}</Button>}
      </div>
    </form>
  );
}
