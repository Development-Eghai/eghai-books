"use client";

import { useState } from "react";
import { Lock } from "lucide-react";
import { Alert, Badge, EmptyState, Modal, Skeleton, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Checkbox, Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, put, useApi } from "@/lib/api";
import { number } from "@/lib/format";
import { ErrorState, friendlyError } from "@/components/app/errors";
import { useWorkspace } from "@/components/app/workspace";
import type { VoucherSeries, VoucherSeriesInput } from "./types";

const READ_ONLY_TITLE = "Your subscription is read-only, so changes are blocked.";
const AFFIX_RE = /^[A-Za-z0-9-]*$/;
const FIELD_KEYS = ["prefix", "suffix", "padding", "start_number", "reset_period"];

/** Numbering series (one per document type): shows the server's next number and lets you change the format. */
export function NumberingTab() {
  const { can, writable } = useWorkspace();
  const { data, error, isLoading, mutate } = useApi<{ items: VoucherSeries[] }>("/app/voucher-types");
  const [editing, setEditing] = useState<VoucherSeries | null>(null);
  const mayEdit = can("voucher_settings:edit");

  if (error && !data) return <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load your numbering series" />;
  if (isLoading || !data) {
    return <div className="space-y-2" aria-busy="true" aria-label="Loading numbering series"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div>;
  }

  const gstMax = data.items.find((s) => s.max_length)?.max_length ?? 16;

  return (
    <>
      <Alert tone="info" className="mb-4" title="How document numbers are built">
        <ul className="list-disc space-y-1 pl-5">
          <li>Numbers look like <span className="font-mono text-[13px]">PREFIX/26-27/0001</span>: your prefix, the financial year (only if the series restarts every year), then a running number with the digits you choose, and an optional suffix at the end.</li>
          <li>Changing a prefix never renumbers documents you have already issued; it applies to the next ones.</li>
          <li>GST documents (invoices, credit notes, debit notes) can be at most {gstMax} characters long, including the slashes.</li>
          <li>Once a series has been used, its start number and yearly restart are locked so the sequence stays unbroken.</li>
        </ul>
      </Alert>

      {data.items.length === 0 ? (
        <EmptyState title="No numbering series found" description="The standard series are created with your business. If you see this, please contact support." />
      ) : (
        <TableWrap>
          <Table>
            <thead>
              <tr>
                <Th>Series</Th><Th>Next number</Th><Th>Prefix</Th><Th>Suffix</Th><Th align="right">Digits</Th>
                <Th align="right">Start number</Th><Th>Restarts each year</Th><Th align="right">Numbered so far</Th>
                {mayEdit && <Th align="right"><span className="sr-only">Actions</span></Th>}
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id}>
                  <Td>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{s.name}</span>
                      {s.gst_document && <Badge tone="info">GST document</Badge>}
                    </div>
                    {s.gst_document && s.max_length && <span className="block text-xs text-muted">At most {s.max_length} characters</span>}
                  </Td>
                  <Td className="whitespace-nowrap font-mono text-[13px]">{s.next_number ?? "—"}</Td>
                  <Td className="font-mono text-[13px]">{s.prefix || <span className="font-sans text-muted">None</span>}</Td>
                  <Td className="font-mono text-[13px]">{s.suffix || <span className="font-sans text-muted">None</span>}</Td>
                  <Td align="right" num>{s.padding}</Td>
                  <Td align="right" num>{number(s.start_number)}</Td>
                  <Td>{s.reset_period === "yearly" ? "Yes" : "No"}</Td>
                  <Td align="right" num>
                    {number(s.used_count)}
                    {s.used_count > 0 && <span className="ml-1.5 inline-flex align-middle text-muted" title="Start number and yearly restart are locked"><Lock size={13} aria-hidden /><span className="sr-only">Start number and yearly restart are locked</span></span>}
                  </Td>
                  {mayEdit && (
                    <Td align="right" className="whitespace-nowrap">
                      <Button size="sm" variant="ghost" disabled={!writable} title={writable ? undefined : READ_ONLY_TITLE} onClick={() => setEditing(s)}>
                        Edit<span className="sr-only"> {s.name} numbering</span>
                      </Button>
                    </Td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
      {!mayEdit && data.items.length > 0 && <p className="mt-3 text-xs text-muted">You can view numbering series but your role can&apos;t change them.</p>}

      {editing && <SeriesModal series={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void mutate(); }} />}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ edit modal
/** Mount only while editing: the form starts from the series' current values each time. */
function SeriesModal({ series, onClose, onSaved }: { series: VoucherSeries; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const locked = series.used_count > 0;
  const [prefix, setPrefix] = useState(series.prefix);
  const [suffix, setSuffix] = useState(series.suffix);
  const [digits, setDigits] = useState(String(series.padding));
  const [start, setStart] = useState(String(series.start_number));
  const [yearly, setYearly] = useState(series.reset_period === "yearly");
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);

  function validate(): Record<string, string> {
    const f: Record<string, string> = {};
    const p = prefix.trim(), s = suffix.trim();
    if (p.length > 6) f.prefix = "Use at most 6 characters.";
    else if (!AFFIX_RE.test(p)) f.prefix = "Use only letters, digits and hyphens.";
    if (s.length > 6) f.suffix = "Use at most 6 characters.";
    else if (!AFFIX_RE.test(s)) f.suffix = "Use only letters, digits and hyphens.";
    if (!/^[1-8]$/.test(digits)) f.padding = "Enter a number from 1 to 8.";
    if (!/^[1-9]\d{0,7}$/.test(start)) f.start_number = "Enter a whole number from 1 to 99,999,999.";
    return f;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const local = validate();
    setFields(local);
    setGeneral(null);
    if (Object.keys(local).length) return;
    const body: VoucherSeriesInput = {
      prefix: prefix.trim(), suffix: suffix.trim(), padding: Number.parseInt(digits, 10),
      start_number: Number.parseInt(start, 10), reset_period: yearly ? "yearly" : "never",
    };
    setBusy(true);
    try {
      const saved = await put<VoucherSeries>(`/app/voucher-types/${series.id}`, body);
      // The next number comes from the server (it knows the financial year and the counters); the browser does not format numbers.
      toast.success(saved?.next_number ? `Saved. The next ${series.name.toLowerCase()} number will be ${saved.next_number}.` : "Numbering series saved.");
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) {
        const mapped: Record<string, string> = {};
        const other: string[] = [];
        for (const [k, v] of Object.entries(e.fields)) { if (FIELD_KEYS.includes(k)) mapped[k] = v; else other.push(v); }
        setFields(mapped);
        setGeneral(other.length ? other.join(" ") : null);
      } else {
        setGeneral(friendlyError(e).message);
      }
    } finally {
      setBusy(false);
    }
  }

  const digitsN = /^[1-8]$/.test(digits) ? Number.parseInt(digits, 10) : 4;
  const layout = [prefix.trim() || null, yearly ? "YY-YY" : null, "0".repeat(digitsN - 1) + "1", suffix.trim() || null].filter(Boolean).join("/");
  const lockHint = `Locked: ${number(series.used_count)} ${series.used_count === 1 ? "document has" : "documents have"} already been numbered with this series.`;

  return (
    <Modal
      open onClose={onClose} size="lg" title={`${series.name} numbering`}
      description={series.next_number ? <>The next number would be <span className="font-mono text-ink">{series.next_number}</span>.</> : undefined}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="series-form" loading={busy}>Save numbering</Button></>}
    >
      <form id="series-form" onSubmit={submit} noValidate className="space-y-4">
        {general && <Alert tone="danger">{general}</Alert>}
        {locked && (
          <Alert tone="info">
            Documents have already been numbered with this series. You can still change the prefix, suffix and number of digits for future documents,
            but the start number and the yearly restart are locked. Documents already issued keep their numbers.
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Prefix" autoComplete="off" spellCheck={false} maxLength={6} value={prefix} error={fields.prefix} className="[&_input]:font-mono"
            hint="Letters, digits and hyphens, up to 6 characters. Leave blank for none." onChange={(e) => setPrefix(e.target.value)} />
          <Input label="Suffix" autoComplete="off" spellCheck={false} maxLength={6} value={suffix} error={fields.suffix} className="[&_input]:font-mono"
            hint="Optional, added at the end after a slash." onChange={(e) => setSuffix(e.target.value)} />
          <Input label="Digits" inputMode="numeric" autoComplete="off" required stepper={{ decimals: 0, min: 1, max: 8 }} value={digits} error={fields.padding}
            hint="Number of digits in the running number, 1 to 8 (4 gives 0001)." onChange={(e) => setDigits(e.target.value.replace(/\D/g, "").slice(0, 1))} />
          <Input label="Start number" inputMode="numeric" autoComplete="off" required stepper={{ decimals: 0, min: 1 }} value={start} error={fields.start_number} disabled={locked}
            hint={locked ? lockHint : "The first number of the series (and of each year, if it restarts yearly)."} onChange={(e) => setStart(e.target.value.replace(/\D/g, "").slice(0, 8))} />
        </div>
        <Checkbox
          label="Restart numbering every financial year" checked={yearly} disabled={locked} error={fields.reset_period}
          hint={locked ? lockHint : "The financial year then appears in the number and the count goes back to the start number each year."}
          onChange={(e) => setYearly(e.target.checked)}
        />
        <div className="rounded-md border border-line-soft bg-canvas/60 px-3 py-2 text-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Layout</p>
          <p className="mt-0.5 font-mono text-[13px] text-ink">{layout}</p>
          <p className="mt-1 text-xs text-muted">
            YY-YY stands for the financial year, for example 26-27. After you save, the table shows the exact next number.
            {series.gst_document && series.max_length ? ` GST documents can be at most ${series.max_length} characters in total; you will be told if this format can produce a longer number.` : ""}
          </p>
        </div>
      </form>
    </Modal>
  );
}
