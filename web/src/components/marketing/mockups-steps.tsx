import clsx from "clsx";
import { Bar, MButton, MCheck, MField, MPanel, MTag } from "./mockup-parts";

/** Step 1: account form and email verification. */
export function RegisterMockup() {
  return (
    <div className="grid gap-3 bg-white p-3 sm:grid-cols-2 sm:p-4">
      <MPanel title="Create your account">
        <div className="grid grid-cols-2 gap-2">
          <MField label="Full name" wide />
          <MField label="Email" wide />
          <MField label="Mobile" />
          <MField label="Country" value="India" />
          <MField label="Password" wide bar="35%" />
        </div>
        <div className="mt-3"><MButton primary>Create account</MButton></div>
      </MPanel>
      <MPanel title="Verify your email">
        <p className="mb-2 text-[11px] leading-snug text-muted">Use the link in your email or enter the 6-digit code.</p>
        <div className="flex gap-1.5">
          {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="flex h-8 w-6 items-center justify-center rounded border border-line bg-white text-[11px] text-muted">·</span>)}
        </div>
        <div className="mt-3 flex gap-2"><MButton primary>Verify</MButton><MButton>Resend</MButton></div>
      </MPanel>
    </div>
  );
}

const STEPS = ["Business", "GST", "Preferences", "Plan", "Review"];

function Stepper({ current }: { current: number }) {
  return (
    <ol className="mb-3 flex flex-wrap gap-1.5">
      {STEPS.map((s, i) => (
        <li key={s} className={clsx("rounded-full px-2.5 py-1 text-[10px] font-medium", i === current ? "bg-brand-600 text-white" : i < current ? "bg-brand-50 text-brand-800" : "bg-canvas text-muted")}>
          {i + 1}. {s}
        </li>
      ))}
    </ol>
  );
}

/** Step 2: business details form. */
export function BusinessMockup() {
  return (
    <div className="bg-white p-3 sm:p-4">
      <Stepper current={0} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <MField label="Business name" wide />
        <MField label="Legal name" />
        <MField label="Type of organisation" value="Select" />
        <MField label="Industry" value="Select" />
        <MField label="State" value="Select" />
        <MField label="City" />
        <MField label="PIN code" bar="30%" />
        <MField label="Financial year starts" value="April" />
      </div>
      <div className="mt-3 flex justify-end"><MButton primary>Save and continue</MButton></div>
    </div>
  );
}

/** Step 3: GST registration (format and checksum check only). */
export function GstMockup() {
  return (
    <div className="bg-white p-3 sm:p-4">
      <Stepper current={1} />
      <div className="grid grid-cols-2 gap-2">
        <MField label="Registered for GST?" value="Yes" />
        <MField label="Registration type" value="Regular" />
        <MField label="GSTIN" value="15 characters" wide />
        <MField label="State" value="Select" />
        <MField label="Filing frequency" value="Monthly" />
      </div>
      <div className="mt-3 rounded-md border border-brand-200 bg-brand-50 p-2.5">
        <p className="text-[11px] font-semibold text-brand-800">Format and checksum check</p>
        <p className="mt-0.5 text-[11px] leading-snug text-ink-soft">Checks the format, state code and check digit. It does not confirm the registration on the GST portal.</p>
      </div>
      <div className="mt-3 flex justify-end"><MButton primary>Save and continue</MButton></div>
    </div>
  );
}

/** Sales invoice editor. Placeholders only. */
export function InvoiceMockup() {
  return (
    <div className="bg-white p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">New invoice</p>
        <MTag tone="neutral">Draft</MTag>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <MField label="Customer" wide />
        <MField label="Invoice date" />
        <MField label="Place of supply" value="Select" />
      </div>
      <div className="mt-3 overflow-hidden rounded border border-line-soft">
        <div className="grid grid-cols-[2fr_1fr_1fr_1fr] gap-2 bg-canvas px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
          <span>Item</span><span>Qty</span><span>Rate</span><span className="text-right">Amount</span>
        </div>
        {[0, 1, 2].map((r) => (
          <div key={r} className="grid grid-cols-[2fr_1fr_1fr_1fr] items-center gap-2 border-t border-line-soft px-2 py-2">
            <Bar w={r === 1 ? "70%" : "85%"} /><Bar w="40%" /><Bar w="55%" /><span className="ml-auto block w-3/5"><Bar w="100%" tone="ink" /></span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-muted">CGST and SGST, IGST or UTGST applied per line</p>
        <div className="flex gap-2"><MButton>Save draft</MButton><MButton primary>Save &amp; post</MButton></div>
      </div>
    </div>
  );
}

/** Trial balance with the real column layout. Placeholders only. */
export function ReportMockup() {
  const rows = [
    { label: "Current Assets", w: "55%" }, { label: "Current Liabilities", w: "48%" },
    { label: "Sales Accounts", w: "62%" }, { label: "Purchase Accounts", w: "40%" }, { label: "Indirect Expenses", w: "30%" },
  ];
  return (
    <div className="bg-white p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">Trial Balance</p>
        <div className="flex flex-wrap gap-1.5"><MButton>CSV</MButton></div>
      </div>
      <div className="overflow-hidden rounded border border-line-soft">
        <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-2 bg-canvas px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
          <span>Ledger</span><span className="text-right">Opening</span><span className="text-right">Debit</span><span className="text-right">Credit</span><span className="text-right">Closing</span>
        </div>
        {rows.map((r, i) => (
          <div key={r.label} className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr] items-center gap-2 border-t border-line-soft px-2 py-2">
            <span className="truncate text-[11px] text-ink">{r.label}</span>
            <span className="ml-auto block w-4/5"><Bar w="100%" tone="ink" /></span>
            <span className="ml-auto block w-4/5">{i % 2 === 0 && <Bar w="100%" tone="ink" />}</span>
            <span className="ml-auto block w-4/5">{i % 2 === 1 && <Bar w="100%" tone="ink" />}</span>
            <span className="ml-auto block w-4/5"><Bar w="100%" tone="ink" /></span>
          </div>
        ))}
      </div>
      <ul className="mt-3"><MCheck done>Total debits and total credits agree</MCheck></ul>
    </div>
  );
}

/** GST summary: output tax against input tax by head. Placeholders only. */
export function GstSummaryMockup() {
  const heads = ["CGST", "SGST", "IGST", "UTGST"];
  return (
    <div className="bg-white p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">GST Summary</p>
        <MTag tone="neutral">Summary, not a return</MTag>
      </div>
      <div className="overflow-hidden rounded border border-line-soft">
        <div className="grid grid-cols-[1.2fr_1fr_1fr_1fr] gap-2 bg-canvas px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
          <span>Tax head</span><span className="text-right">Output</span><span className="text-right">Input</span><span className="text-right">Net</span>
        </div>
        {heads.map((h) => (
          <div key={h} className="grid grid-cols-[1.2fr_1fr_1fr_1fr] items-center gap-2 border-t border-line-soft px-2 py-2">
            <span className="text-[11px] text-ink">{h}</span>
            <span className="ml-auto block w-4/5"><Bar w="100%" tone="ink" /></span>
            <span className="ml-auto block w-4/5"><Bar w="100%" tone="ink" /></span>
            <span className="ml-auto block w-4/5"><Bar w="100%" tone="ink" /></span>
          </div>
        ))}
      </div>
    </div>
  );
}
