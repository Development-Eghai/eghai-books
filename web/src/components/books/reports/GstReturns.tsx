"use client";

/**
 * GST Returns: GSTR-1 (tables + the Offline Tool JSON file) and GSTR-3B (the figure for each box), prepared from posted
 * documents by `GET /app/reports/gstr-1` and `/gstr-3b`. Nothing is filed from here, and the screen says so.
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { FileJson } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Alert, EmptyState, PageHeader, Table, TableWrap, Tabs, Td, Th } from "@/components/ui/layout";
import { ApiError, useApi } from "@/lib/api";
import { date } from "@/lib/format";
import { downloadCsv } from "@/lib/books/csv";
import { RequirePermission } from "@/components/app/helpers";
import { todayISO } from "@/components/books/shared";
import { AboutReport, Amount, CsvButton, PrintButton, PrintHeader, ReportBody } from "./common";
import { fmtMoney, isNegative } from "./format";

// ------------------------------------------------------------------------------------------------ types
type Frequency = "monthly" | "quarterly";
interface Registration { id: string; gstin: string; state_name: string | null; registration_type_label: string | null; filing_frequency: string | null }
interface Head {
  registration: Registration; registrations: Registration[];
  period: { from: string; to: string; month: string; fp: string; label: string; frequency: Frequency };
  applicable: boolean; reason?: string;
}
interface Money { taxable: string; igst: string; cgst: string; sgst: string; cess: string }
interface Issue { level: "error" | "warning" | "info"; message: string }
interface DocRow extends Money { id: string; number: string; date: string; party: string | null; gstin: string | null; place_of_supply: string; value: string; rates: string[]; original_number?: string | null }
interface HsnRow extends Money { hsn_sac: string; description: string; uqc: string; quantity: string; rate: string }
interface Gstr1 extends Head {
  summary: (Money & { table: string; key: string; label: string; count: number })[];
  b2b: DocRow[]; b2cl: DocRow[]; cdnr: DocRow[]; cdnur: DocRow[];
  b2cs: (Money & { supply_type: string; place_of_supply: string; rate: string })[];
  hsn_b2b: HsnRow[]; hsn_b2c: HsnRow[]; hsn_split: boolean;
  documents: { document_type: string; from: string; to: string; total: number; cancelled: number; net_issued: number }[];
  nil: { supply_type: string; label: string; amount: string }[];
  issues: Issue[]; notes: string[]; file: object; file_name: string;
}
interface Box extends Partial<Money> { box: string; label: string; tracked: boolean; note?: string }
interface Gstr3b extends Head {
  outward: Box[]; itc: Box[];
  inter_state: Record<"unregistered" | "composition", { place_of_supply: string; taxable: string; igst: string }[]>;
  exempt_inward: { label: string; inter: string; intra: string }[];
  issues: Issue[]; notes: string[];
}

// ------------------------------------------------------------------------------------------------ helpers
const TONE = { error: "danger", warning: "warning", info: "info" } as const;
const MONEY_COLS: [keyof Money, string][] = [["taxable", "Taxable value"], ["igst", "Integrated tax"], ["cgst", "Central tax"], ["sgst", "State / UT tax"], ["cess", "Cess"]];

function M({ v }: { v: string | undefined }) {
  return <Amount negative={isNegative(v)}>{fmtMoney(v)}</Amount>;
}

function MoneyHeads() {
  return <>{MONEY_COLS.map(([k, l]) => <Th key={k} align="right">{l}</Th>)}</>;
}

function MoneyCells({ r }: { r: Partial<Money> }) {
  return <>{MONEY_COLS.map(([k]) => <Td key={k} align="right"><M v={r[k]} /></Td>)}</>;
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <details className="rounded-md border border-line bg-white print:border-0" open={count > 0 && count <= 15}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-medium text-ink hover:bg-canvas [&::-webkit-details-marker]:hidden">
        {title}<span className="rounded-full bg-canvas px-1.5 py-0.5 text-xs text-ink-soft">{count}</span>
      </summary>
      <div className="border-t border-line-soft p-3">
        {count === 0 ? <p className="px-1 py-2 text-sm text-muted">Nothing for this period.</p> : children}
      </div>
    </details>
  );
}

function Issues({ issues }: { issues: Issue[] }) {
  return <>{issues.map((i) => <Alert key={i.message} tone={TONE[i.level]}>{i.message}</Alert>)}</>;
}

function downloadJson(name: string, data: object) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The last eight quarters that have started, newest first, as their last month ("2026-06"). */
function recentQuarters(): { value: string; label: string }[] {
  const t = todayISO();
  let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  m = Math.ceil(m / 3) * 3;
  const out = [];
  const short = (mm: number) => new Date(2000, mm - 1, 1).toLocaleString("en-IN", { month: "short" });
  for (let i = 0; i < 8; i++) {
    out.push({ value: `${y}-${String(m).padStart(2, "0")}`, label: `${short(m - 2)}–${short(m)} ${y}` });
    m -= 3; if (m <= 0) { m += 12; y -= 1; }
  }
  return out;
}

function docHref(r: DocRow, note: boolean) {
  return note ? `/app/sales/credit-notes/${r.id}` : `/app/sales/invoices/${r.id}`;
}

function DocTable({ rows, note = false, caption }: { rows: DocRow[]; note?: boolean; caption: string }) {
  return (
    <TableWrap>
      <Table>
        <caption className="sr-only">{caption}</caption>
        <thead><tr><Th>Number</Th><Th>Date</Th><Th>Party</Th><Th>Place of supply</Th><Th align="right">Value</Th><MoneyHeads /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap font-medium">
                <Link href={docHref(r, note)} className="text-brand-700 underline-offset-2 hover:underline">{r.number}</Link>
                {r.original_number && <span className="block text-xs font-normal text-muted">against {r.original_number}</span>}
              </Td>
              <Td className="whitespace-nowrap">{date(r.date)}</Td>
              <Td>{r.party}{r.gstin && <span className="num block text-xs text-muted">{r.gstin}</span>}</Td>
              <Td className="whitespace-nowrap">{r.place_of_supply}</Td>
              <Td align="right"><M v={r.value} /></Td>
              <MoneyCells r={r} />
            </tr>
          ))}
        </tbody>
      </Table>
    </TableWrap>
  );
}

function HsnTable({ rows, caption }: { rows: HsnRow[]; caption: string }) {
  return (
    <TableWrap>
      <Table>
        <caption className="sr-only">{caption}</caption>
        <thead><tr><Th>HSN / SAC</Th><Th>UQC</Th><Th align="right">Quantity</Th><Th align="right">Rate</Th><MoneyHeads /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.hsn_sac}|${r.uqc}|${r.rate}`}>
              <Td className="whitespace-nowrap font-medium">{r.hsn_sac}<span className="block max-w-48 truncate text-xs font-normal text-muted">{r.description}</span></Td>
              <Td>{r.uqc}</Td>
              <Td align="right" num>{r.quantity}</Td>
              <Td align="right" num>{r.rate}%</Td>
              <MoneyCells r={r} />
            </tr>
          ))}
        </tbody>
      </Table>
    </TableWrap>
  );
}

// ------------------------------------------------------------------------------------------------ GSTR-1
function Gstr1View({ d }: { d: Gstr1 }) {
  const empty = d.summary.every((s) => s.count === 0) && d.documents.length === 0;
  return (
    <div className="space-y-4">
      <Issues issues={d.issues} />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-white px-4 py-3 print:hidden">
        <div className="text-sm">
          <p className="font-medium text-ink">{d.file_name}</p>
          <p className="text-muted">Upload it on the GST portal: Returns Dashboard › GSTR-1 › Prepare offline › Upload, or open it in the GST Returns Offline Tool. Check every table before you file.</p>
        </div>
        <Button icon={<FileJson size={16} aria-hidden />} onClick={() => downloadJson(d.file_name, d.file)}>Download JSON for the portal</Button>
      </div>

      <TableWrap>
        <Table>
          <caption className="sr-only">GSTR-1 summary for {d.period.label}</caption>
          <thead><tr><Th>Table</Th><Th>Section</Th><Th align="right">Count</Th><MoneyHeads /></tr></thead>
          <tbody>
            {d.summary.map((s) => (
              <tr key={s.key}><Td className="font-medium">{s.table}</Td><Td>{s.label}</Td><Td align="right" num>{s.count}</Td><MoneyCells r={s} /></tr>
            ))}
          </tbody>
        </Table>
      </TableWrap>

      {empty ? (
        <EmptyState title="No posted sales in this period" description="If that is right, file a nil GSTR-1 on the portal. Otherwise post your invoices first, or choose another period." />
      ) : (
        <div className="space-y-3">
          <Section title="4A · B2B invoices" count={d.b2b.length}><DocTable rows={d.b2b} caption="B2B invoices" /></Section>
          <Section title="5 · B2C large invoices" count={d.b2cl.length}><DocTable rows={d.b2cl} caption="B2C large invoices" /></Section>
          <Section title="7 · B2C others" count={d.b2cs.length}>
            <TableWrap>
              <Table>
                <caption className="sr-only">B2C others by place of supply and rate</caption>
                <thead><tr><Th>Supply</Th><Th>Place of supply</Th><Th align="right">Rate</Th><MoneyHeads /></tr></thead>
                <tbody>
                  {d.b2cs.map((r) => (
                    <tr key={`${r.supply_type}|${r.place_of_supply}|${r.rate}`}>
                      <Td>{r.supply_type}</Td><Td>{r.place_of_supply}</Td><Td align="right" num>{r.rate}%</Td><MoneyCells r={r} />
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </Section>
          <Section title="9B · Credit notes to registered buyers" count={d.cdnr.length}><DocTable rows={d.cdnr} note caption="Credit notes to registered buyers" /></Section>
          <Section title="9B · Credit notes to unregistered buyers" count={d.cdnur.length}><DocTable rows={d.cdnur} note caption="Credit notes to unregistered buyers" /></Section>
          <Section title={d.hsn_split ? "12 · HSN summary, B2B" : "12 · HSN summary"} count={d.hsn_b2b.length}><HsnTable rows={d.hsn_b2b} caption="HSN summary of supplies to registered buyers" /></Section>
          {d.hsn_split && <Section title="12 · HSN summary, B2C" count={d.hsn_b2c.length}><HsnTable rows={d.hsn_b2c} caption="HSN summary of supplies to unregistered buyers" /></Section>}
          <Section title="13 · Documents issued" count={d.documents.length}>
            <TableWrap>
              <Table>
                <caption className="sr-only">Documents issued during the period</caption>
                <thead><tr><Th>Document</Th><Th>From</Th><Th>To</Th><Th align="right">Total</Th><Th align="right">Cancelled</Th><Th align="right">Net issued</Th></tr></thead>
                <tbody>
                  {d.documents.map((r) => (
                    <tr key={`${r.document_type}|${r.from}`}>
                      <Td>{r.document_type}</Td><Td className="num whitespace-nowrap">{r.from}</Td><Td className="num whitespace-nowrap">{r.to}</Td>
                      <Td align="right" num>{r.total}</Td><Td align="right" num>{r.cancelled}</Td><Td align="right" num>{r.net_issued}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </Section>
          <Section title="8 · Nil-rated, exempt and non-GST (enter on the portal)" count={d.nil.length}>
            <p className="mb-2 px-1 text-sm text-ink-soft">Not in the file: your books don&apos;t record which of the three each 0% sale is. Enter these totals in Table 8 on the portal, split into the right columns.</p>
            <TableWrap>
              <Table>
                <caption className="sr-only">Nil-rated, exempt and non-GST supplies</caption>
                <thead><tr><Th>Description</Th><Th align="right">Amount</Th></tr></thead>
                <tbody>{d.nil.map((r) => <tr key={r.supply_type}><Td>{r.label}</Td><Td align="right"><M v={r.amount} /></Td></tr>)}</tbody>
              </Table>
            </TableWrap>
          </Section>
        </div>
      )}
      <AboutReport notes={d.notes} />
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ GSTR-3B
function BoxRows({ rows }: { rows: Box[] }) {
  return (
    <>
      {rows.map((r) => (
        <tr key={`${r.box}|${r.label}`}>
          <Td className="whitespace-nowrap font-medium">{r.box}</Td>
          <Td>{r.label}{r.note && <span className="block text-xs text-muted">{r.note}</span>}</Td>
          {r.tracked ? <MoneyCells r={r} /> : <Td align="right" className="whitespace-nowrap italic text-muted">Not in your books</Td>}
          {!r.tracked && <><Td /><Td /><Td /><Td /></>}
        </tr>
      ))}
    </>
  );
}

function Gstr3bView({ d }: { d: Gstr3b }) {
  const states = [...d.inter_state.unregistered.map((r) => ({ ...r, to: "Unregistered persons" })),
    ...d.inter_state.composition.map((r) => ({ ...r, to: "Composition taxable persons" }))];
  return (
    <div className="space-y-4">
      <Issues issues={d.issues} />
      <TableWrap>
        <Table>
          <caption className="px-3 py-2 text-left text-sm font-semibold text-ink">3.1 Outward supplies and inward supplies liable to reverse charge</caption>
          <thead><tr><Th>Box</Th><Th>Nature of supplies</Th><MoneyHeads /></tr></thead>
          <tbody><BoxRows rows={d.outward} /></tbody>
        </Table>
      </TableWrap>
      <TableWrap>
        <Table>
          <caption className="px-3 py-2 text-left text-sm font-semibold text-ink">3.2 Inter-State supplies to unregistered and composition persons</caption>
          <thead><tr><Th>Made to</Th><Th>Place of supply</Th><Th align="right">Taxable value</Th><Th align="right">Integrated tax</Th></tr></thead>
          <tbody>
            {states.length === 0 ? <tr><Td className="text-muted">None this period.</Td><Td /><Td /><Td /></tr> : states.map((r) => (
              <tr key={`${r.to}|${r.place_of_supply}`}><Td>{r.to}</Td><Td>{r.place_of_supply}</Td><Td align="right"><M v={r.taxable} /></Td><Td align="right"><M v={r.igst} /></Td></tr>
            ))}
          </tbody>
        </Table>
      </TableWrap>
      <TableWrap>
        <Table>
          <caption className="px-3 py-2 text-left text-sm font-semibold text-ink">4 Eligible ITC</caption>
          <thead><tr><Th>Box</Th><Th>Details</Th><MoneyHeads /></tr></thead>
          <tbody><BoxRows rows={d.itc} /></tbody>
        </Table>
      </TableWrap>
      <TableWrap>
        <Table>
          <caption className="px-3 py-2 text-left text-sm font-semibold text-ink">5 Exempt, nil-rated and non-GST inward supplies</caption>
          <thead><tr><Th>Nature of supplies</Th><Th align="right">Inter-State</Th><Th align="right">Intra-State</Th></tr></thead>
          <tbody>
            {d.exempt_inward.map((r) => <tr key={r.label}><Td>{r.label}</Td><Td align="right"><M v={r.inter} /></Td><Td align="right"><M v={r.intra} /></Td></tr>)}
          </tbody>
        </Table>
      </TableWrap>
      <AboutReport notes={d.notes} />
    </div>
  );
}

function csv3b(d: Gstr3b) {
  const money = (r: Partial<Money>) => MONEY_COLS.map(([k]) => r[k] ?? "");
  downloadCsv(`gstr-3b_${d.registration.gstin}_${d.period.fp}`, [
    ["Box", "Details", ...MONEY_COLS.map(([, l]) => l)],
    ...[...d.outward, ...d.itc].map((r) => [r.box, r.label, ...(r.tracked ? money(r) : ["Not in your books", "", "", "", ""])]),
    [],
    ["3.2 Made to", "Place of supply", "Taxable value", "Integrated tax"],
    ...d.inter_state.unregistered.map((r) => ["Unregistered persons", r.place_of_supply, r.taxable, r.igst]),
    ...d.inter_state.composition.map((r) => ["Composition taxable persons", r.place_of_supply, r.taxable, r.igst]),
    [],
    ["5 Nature of supplies", "Inter-State", "Intra-State"],
    ...d.exempt_inward.map((r) => [r.label, r.inter, r.intra]),
  ]);
}

// ------------------------------------------------------------------------------------------------ page
function Inner() {
  const [tab, setTab] = useState<"gstr1" | "gstr3b">("gstr1");
  const [regId, setRegId] = useState<string>();
  const [frequency, setFrequency] = useState<Frequency>();
  const [month, setMonth] = useState<string>();
  const path = tab === "gstr1" ? "/app/reports/gstr-1" : "/app/reports/gstr-3b";
  const r = useApi<Gstr1 & Gstr3b>(path, { params: { registration_id: regId, frequency, period: month }, swr: { keepPreviousData: true } });
  const d = r.data;
  const freq = frequency ?? d?.period.frequency ?? "monthly";
  const shownMonth = month ?? d?.period.month ?? "";
  const fieldErrors = r.error instanceof ApiError ? Object.values(r.error.fields) : [];
  const ready = d && d.applicable;

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="GST Returns"
          description="GSTR-1 and GSTR-3B prepared from your posted invoices, bills and notes. Download the GSTR-1 file for the portal and compare GSTR-3B box by box. eGhai Books does not file returns."
          actions={<>
            {tab === "gstr3b" && <CsvButton onClick={() => d && csv3b(d)} disabled={!ready} />}
            <PrintButton />
          </>}
        />
      </div>

      <div className="space-y-5">
        <Alert tone="warning" title="Prepared from your books. Nothing is filed with the GST portal.">
          Check every figure before you file. You file and sign the return yourself on gst.gov.in (or through your tax adviser).
        </Alert>

        <div className="flex flex-wrap items-start gap-3 print:hidden">
          {d && d.registrations.length > 1 && (
            <Select label="GSTIN" value={regId ?? d.registration.id} onChange={(e) => setRegId(e.target.value)} className="w-full sm:w-64">
              {d.registrations.map((g) => <option key={g.id} value={g.id}>{g.gstin}{g.state_name ? ` · ${g.state_name}` : ""}</option>)}
            </Select>
          )}
          <Select label="Return filed" value={freq} className="w-full sm:w-44"
            onChange={(e) => { const f = e.target.value as Frequency; setFrequency(f); if (f === "quarterly") setMonth(undefined); }}>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly (QRMP)</option>
          </Select>
          {freq === "monthly" ? (
            <Input label="Month" type="month" value={shownMonth} max={todayISO().slice(0, 7)} className="w-full sm:w-44"
              onChange={(e) => e.target.value && setMonth(e.target.value)} />
          ) : (
            <Select label="Quarter" value={shownMonth} onChange={(e) => setMonth(e.target.value)} className="w-full sm:w-44">
              {recentQuarters().map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
            </Select>
          )}
          {d && <p className="num self-end pb-2.5 text-sm text-muted">GSTIN {d.registration.gstin} · {date(d.period.from)} – {date(d.period.to)}</p>}
        </div>

        <Tabs tabs={[{ key: "gstr1", label: "GSTR-1" }, { key: "gstr3b", label: "GSTR-3B" }]} value={tab} onChange={setTab} className="print:hidden" />

        {fieldErrors.length > 0 ? (
          <Alert tone="warning" title="Can't prepare this return yet">
            {fieldErrors.join(" ")}{" "}
            {fieldErrors.some((m) => m.includes("Settings")) && <Link href="/app/settings/gst" className="font-medium text-brand-700 underline underline-offset-2">Open GST Configuration</Link>}
          </Alert>
        ) : (
          <ReportBody loading={!d} error={r.error} onRetry={() => void r.mutate()} title="We couldn't prepare this return">
            {d && !d.applicable && <Alert tone="info" title="Not needed for this registration">{d.reason}</Alert>}
            {ready && (
              <>
                <PrintHeader title={tab === "gstr1" ? "GSTR-1 (prepared from the books)" : "GSTR-3B (prepared from the books)"}
                  subtitle={`GSTIN ${d.registration.gstin} · ${d.period.label}`} />
                {tab === "gstr1" && "summary" in d ? <Gstr1View d={d} /> : null}
                {tab === "gstr3b" && "outward" in d ? <Gstr3bView d={d} /> : null}
              </>
            )}
          </ReportBody>
        )}
      </div>
    </>
  );
}

export function GstReturns() {
  return <RequirePermission permission="gst_report:view" what="GST reports"><Inner /></RequirePermission>;
}
