"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Download, FileUp, Upload } from "lucide-react";
import { Alert, Badge, Card, CardHeader, PageHeader, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Checkbox, Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post } from "@/lib/api";
import { money } from "@/lib/format";
import { friendlyError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { invalidate, useWorkspace } from "@/components/app/workspace";
import { todayISO } from "@/components/books/shared";
import { ITEMS_HREF } from "./ItemList";

interface Result {
  rows: number; ready: number; imported: number; with_opening_stock: number; opening_value: string; new_groups: string[];
  unknown_columns: string[]; skipped: { row: number; name: string }[]; errors: { row: number; name: string | null; problems: string[] }[];
}

const COLUMNS: [string, string][] = [
  ["name", "Required. Unique item name."],
  ["kind", "product (default) or service."],
  ["sku", "Optional. Your own code, unique if used."],
  ["barcode", "Optional. The number under the product's barcode (EAN/UPC). In Excel, format this column as Text so long numbers are not changed."],
  ["hsn_sac", "4, 6 or 8 digits. Services use SAC codes starting with 99."],
  ["unit", "One of your units, e.g. Nos, Kg, Box (default Nos)."],
  ["gst_rate", "e.g. 0, 5, 12, 18 or 28."],
  ["sale_price / purchase_price", "Per unit, numbers only."],
  ["price_includes_tax", "yes or no (default no)."],
  ["stock_group", "Optional. Use > for sub-groups, e.g. Electronics > Cameras. Missing groups are created."],
  ["reorder_level", "Optional. Low-stock alert level."],
  ["opening_qty / opening_rate", "Optional opening stock and its cost per unit (defaults to the purchase price)."],
  ["description", "Optional."],
];

export function ItemImportPage() {
  return (
    <RequirePermission permission="product:create" what="importing products and services">
      <ImportForm />
    </RequirePermission>
  );
}

function ImportForm() {
  const router = useRouter();
  const toast = useToast();
  const { canEdit } = useWorkspace();
  const editable = canEdit("product:create");
  const [file, setFile] = useState<File | null>(null);
  const [skip, setSkip] = useState(false);
  const [openingDate, setOpeningDate] = useState(todayISO());
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "import" | null>(null);

  async function run(dryRun: boolean) {
    if (!file) return;
    if (file.size > 3_000_000) { setError("The file is larger than 3 MB. Split it into smaller files."); return; }
    setBusy(dryRun ? "check" : "import"); setError(null);
    try {
      const csv = await file.text();
      const r = await post<Result>("/app/items/import", { csv, dry_run: dryRun, skip_existing: skip, opening_date: openingDate || null });
      setResult(r);
      if (!dryRun && r.imported > 0) {
        void invalidate("/app/items"); void invalidate("/app/stock");
        toast.success(`${r.imported} ${r.imported === 1 ? "item" : "items"} imported.`);
        router.push(ITEMS_HREF);
      }
    } catch (e) {
      setResult(null);
      setError(e instanceof ApiError && e.fields ? Object.values(e.fields).join(" ") || friendlyError(e).message : friendlyError(e).message);
    } finally {
      setBusy(null);
    }
  }

  const canImport = result && result.errors.length === 0 && result.ready > 0;

  return (
    <>
      <Link href={ITEMS_HREF} className="text-sm font-medium text-brand-700 hover:underline">← Products & Services</Link>
      <PageHeader title="Import products and services" description="Add many items at once from a CSV file (Excel: File → Save As → CSV UTF-8), with their opening stock if you like." />
      <ReadOnlyNotice />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <CardHeader title="1. Get the sample file" description="Fill in your items in the same columns. Column names are matched loosely (for example HSN, UOM or GST % also work)." />
          <a href="/api/v1/app/items/import/sample.csv" download
            className="mb-4 inline-flex h-10 items-center gap-2 rounded-md border border-line bg-white px-4 text-sm font-medium text-ink hover:bg-canvas">
            <Download size={16} aria-hidden /> Download sample CSV
          </a>
          <TableWrap>
            <Table>
              <caption className="sr-only">Columns in the import file</caption>
              <thead><tr><Th>Column</Th><Th>What to put in it</Th></tr></thead>
              <tbody>{COLUMNS.map(([c, w]) => <tr key={c}><Td className="whitespace-nowrap font-mono text-xs">{c}</Td><Td className="text-sm text-ink-soft">{w}</Td></tr>)}</tbody>
            </Table>
          </TableWrap>
        </Card>

        <Card className="self-start">
          <CardHeader title="2. Upload and check" />
          <fieldset disabled={!editable || busy !== null} className="space-y-4">
            <div>
              <label htmlFor="import-file" className="mb-1.5 block text-sm font-medium text-ink">CSV file</label>
              <input id="import-file" type="file" accept=".csv,text/csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); setError(null); }}
                className="block w-full text-sm text-ink file:mr-3 file:rounded-md file:border file:border-line file:bg-canvas file:px-3 file:py-2 file:text-sm file:font-medium" />
            </div>
            <Input type="date" label="Opening stock date" value={openingDate} onChange={(e) => { setOpeningDate(e.target.value); setResult(null); }}
              hint="Used only for rows with an opening quantity. Usually the first day you start using eGhai Books." />
            <Checkbox label="Skip items that already exist" checked={skip} onChange={(e) => { setSkip(e.target.checked); setResult(null); }}
              hint="Otherwise a row with an existing item name stops the import." />
            <Button variant="secondary" className="w-full" icon={<FileUp size={16} aria-hidden />} loading={busy === "check"} disabled={!file} onClick={() => void run(true)}>Check file</Button>
            <Button className="w-full" icon={<Upload size={16} aria-hidden />} loading={busy === "import"} disabled={!canImport} onClick={() => void run(false)}>
              {canImport ? `Import ${result!.ready} ${result!.ready === 1 ? "item" : "items"}` : "Import"}
            </Button>
            <p className="text-xs text-muted">Nothing is saved until you press Import. If any row has a problem, nothing is imported.</p>
          </fieldset>
        </Card>
      </div>

      {error && <Alert tone="danger" className="mt-5" title="The file could not be read">{error}</Alert>}
      {result && (
        <Card className="mt-5">
          <CardHeader title="Check result" />
          <div className="mb-3 flex flex-wrap gap-2 text-sm">
            <Badge tone={result.errors.length ? "neutral" : "success"}>{result.ready} ready</Badge>
            {result.errors.length > 0 && <Badge tone="danger">{result.errors.length} with problems</Badge>}
            {result.skipped.length > 0 && <Badge>{result.skipped.length} skipped (already exist)</Badge>}
            {result.with_opening_stock > 0 && <Badge tone="info">{result.with_opening_stock} with opening stock · {money(result.opening_value)}</Badge>}
          </div>
          {result.new_groups.length > 0 && <p className="mb-2 text-sm text-ink-soft">New stock groups to be created: {result.new_groups.join(", ")}.</p>}
          {result.unknown_columns.length > 0 && <p className="mb-2 text-sm text-ink-soft">Ignored columns: {result.unknown_columns.join(", ")}.</p>}
          {result.errors.length > 0 ? (
            <TableWrap>
              <Table>
                <caption className="sr-only">Rows with problems</caption>
                <thead><tr><Th>Row</Th><Th>Name</Th><Th>Problem</Th></tr></thead>
                <tbody>
                  {result.errors.map((e) => (
                    <tr key={e.row}><Td num>{e.row}</Td><Td>{e.name ?? <span className="text-muted">—</span>}</Td><Td className="text-sm text-danger-700">{e.problems.join(" ")}</Td></tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          ) : result.ready > 0 ? (
            <Alert tone="success">Everything looks right. Press <strong>Import {result.ready} {result.ready === 1 ? "item" : "items"}</strong> to save them.</Alert>
          ) : (
            <Alert tone="info">There is nothing new to import in this file.</Alert>
          )}
        </Card>
      )}
    </>
  );
}
