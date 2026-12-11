"use client";

import { Download } from "lucide-react";
import { RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { Alert, Card, PageHeader } from "@/components/ui/layout";

/** Where the zip comes from. A plain same-origin link: the browser streams it to disk and the session cookie authenticates it. */
const EXPORT_URL = "/api/v1/app/export/books";

/** What is in the zip, one entry per file (kept in step with backend/app/services/export.py). */
const FILES: { file: string; what: string }[] = [
  { file: "customers.csv", what: "Your customers with GSTIN, state, address, contact details and credit terms." },
  { file: "suppliers.csv", what: "Your suppliers with the same details." },
  { file: "items.csv", what: "Your items and services: HSN / SAC, unit, GST rate, prices and stock group." },
  { file: "stock_groups.csv", what: "Your stock groups, written as their full path (for example Electronics › Mobiles)." },
  { file: "stock_adjustments.csv", what: "Opening stock and stock adjustments, including cancelled ones." },
  { file: "stock_movements.csv", what: "Every stock movement: date, product, document, quantity in or out and unit cost." },
  { file: "account_groups.csv", what: "The account groups your ledgers sit under." },
  { file: "ledgers.csv", what: "Every ledger with its group, opening balance and whether it is active." },
  { file: "vouchers.csv", what: "Every voucher: number, type, date, status, amount and narration. Cancelled vouchers are included and marked." },
  { file: "journal_lines.csv", what: "The double-entry journal: the debit and credit lines of every voucher, including the reversing lines of cancelled ones." },
  { file: "invoices.csv", what: "Sales invoices, purchase bills, credit notes and debit notes, with party, tax totals and the document each note corrects. Cancelled documents are included and marked; drafts are included as drafts." },
  { file: "invoice_lines.csv", what: "The lines of all of those documents: quantity, rate, discount, GST rate and the tax on each line." },
  { file: "payment_allocations.csv", what: "Which receipt, payment or credit / debit note was applied to which invoice or bill, and for how much." },
  { file: "bank_clearings.csv", what: "The dates on which bank entries were marked as cleared." },
  { file: "financial_years.csv", what: "Your financial years and whether each is open or closed." },
  { file: "README.txt", what: "A short note describing the files." },
];

/** /app/settings/export: one honest download of the whole set of books as a zip of CSV files. */
export function ExportPage() {
  const { writable, ws } = useWorkspace();
  return (
    <RequirePermission permission="voucher:export" what="exporting your data">
      <PageHeader
        title="Export your data"
        description="A copy of everything recorded in your books, as plain CSV files you can open in a spreadsheet or hand to your accountant."
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <h2 className="text-base font-semibold text-ink">What the download contains</h2>
          <p className="mt-1 text-sm text-muted">One .zip file with these files, for {ws.company?.name ?? "your business"}.</p>
          <dl className="mt-4 divide-y divide-line-soft">
            {FILES.map((f) => (
              <div key={f.file} className="grid gap-1 py-2.5 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-4">
                <dt className="break-all font-mono text-xs font-medium text-ink">{f.file}</dt>
                <dd className="text-sm text-ink-soft">{f.what}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <div className="space-y-5 lg:sticky lg:top-20 lg:self-start">
          <Card>
            <h2 className="text-base font-semibold text-ink">Download</h2>
            <p className="mt-1 text-sm text-ink-soft">
              The file is prepared when you click, so for a business with many records the download may take a few seconds to begin.
              Each download is recorded in your audit trail.
            </p>
            <a
              href={EXPORT_URL} download
              className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-brand-600 px-6 text-base font-medium text-white shadow-sm transition-colors hover:bg-brand-700 active:bg-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              <Download size={18} aria-hidden /> Download all my data (.zip)
            </a>
            <p className="mt-3 text-xs text-muted">
              If nothing downloads, check that you are still signed in and try again.
            </p>
          </Card>

          <Card>
            <h2 className="text-base font-semibold text-ink">Good to know</h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
              <li>Amounts are written exactly as stored: two decimal places, no currency symbol, no rounding.</li>
              <li>It is a copy of <strong className="font-medium text-ink">your own records</strong> for your use or your accountant. It is not a GST return and cannot be filed on the GST portal.</li>
              <li>Text that starts with =, +, - or @ has an apostrophe added in front so a spreadsheet does not run it as a formula.</li>
              <li>The files open in Excel and Google Sheets. Dates are written as YYYY-MM-DD.</li>
            </ul>
          </Card>

          <Alert tone={writable ? "info" : "warning"} title="Export stays available even if your subscription has expired">
            {writable
              ? "You can always take your data with you, whatever happens to your subscription."
              : "Your subscription is read-only right now, so changes are blocked, but you can still download all your data here."}
          </Alert>
        </div>
      </div>
    </RequirePermission>
  );
}
