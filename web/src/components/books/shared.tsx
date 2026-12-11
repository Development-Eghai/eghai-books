"use client";

/**
 * Building blocks shared by every books screen (customers, invoices, vouchers, reports).
 * Keep this file small and generic: screen-specific logic belongs with the screen.
 */
import type { StepOpts } from "@/components/ui/stepper";
import clsx from "clsx";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Loader2, X } from "lucide-react";
import { useApi } from "@/lib/api";
import { money } from "@/lib/format";
import { Badge, useDebounced } from "@/components/ui/layout";
import { Input } from "@/components/ui/form";
import type { DocStatus, DrCr, Item, Ledger, Page, Party } from "@/lib/books/types";

// ------------------------------------------------------------------------------------------------ small display helpers
/** Today as YYYY-MM-DD in India time (what a date <input> and the API expect). */
export function todayISO(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "1,500.00 Dr" style balance. Zero shows as plain "0.00". */
export function DrCrText({ value, className }: { value: DrCr | null | undefined; className?: string }) {
  if (!value) return <span className={className}>—</span>;
  const zero = Number(value.amount) === 0;
  return (
    <span className={clsx("num whitespace-nowrap", className)}>
      {money(value.amount)}
      {!zero && <span className="ml-1 text-xs font-medium text-muted">{value.side}</span>}
    </span>
  );
}

const STATUS_TONE: Record<DocStatus, "neutral" | "success" | "danger"> = { draft: "neutral", posted: "success", cancelled: "danger" };
export function StatusBadge({ status }: { status: DocStatus | "posted" | "cancelled" }) {
  return <Badge tone={STATUS_TONE[status]}>{status === "draft" ? "Draft" : status === "posted" ? "Posted" : "Cancelled"}</Badge>;
}

export function PaymentBadge({ status, overdue }: { status: "unpaid" | "partial" | "paid" | null; overdue?: boolean }) {
  if (!status) return null;
  if (status === "paid") return <Badge tone="success">Paid</Badge>;
  if (overdue) return <Badge tone="danger">Overdue</Badge>;
  return <Badge tone={status === "partial" ? "warning" : "info"}>{status === "partial" ? "Part paid" : "Unpaid"}</Badge>;
}

// ------------------------------------------------------------------------------------------------ money / number input
/**
 * Text input that only lets a valid decimal be typed (digits and one point, at most `decimals` places) and keeps the value
 * as a STRING, so nothing is ever rounded or turned into a float in the browser.
 */
export function MoneyInput({
  value, onChange, decimals = 2, label, hint, error, required, id, disabled, placeholder = "0.00", className, name, stepper,
}: {
  value: string; onChange: (v: string) => void; decimals?: number; label?: ReactNode; hint?: ReactNode; error?: string;
  required?: boolean; id?: string; disabled?: boolean; placeholder?: string; className?: string; name?: string;
  /** Up / down arrows; on by default (steps of 1). Pass false to turn them off. */
  stepper?: StepOpts | false;
}) {
  const re = useMemo(() => new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`), [decimals]);
  return (
    <Input
      id={id} name={name} label={label} hint={hint} error={error} required={required} disabled={disabled} className={className}
      inputMode="decimal" autoComplete="off" placeholder={placeholder} value={value} stepper={stepper === false ? undefined : { decimals, ...stepper }}
      onChange={(e) => { const v = e.target.value.replace(/,/g, ""); if (re.test(v)) onChange(v); }}
    />
  );
}

// ------------------------------------------------------------------------------------------------ async combobox
interface ComboProps<T> {
  label?: ReactNode;
  /** Accessible name when there is no visible label (e.g. inside a table cell). */
  ariaLabel?: string;
  /** Smaller control for dense tables. */
  compact?: boolean;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  /** API path returning `{ items: T[] }`. The typed text is sent as `q`. */
  path: string;
  params?: Record<string, string | number | boolean | undefined>;
  value: T | null;
  onChange: (v: T | null) => void;
  getKey: (v: T) => string;
  getLabel: (v: T) => string;
  getSub?: (v: T) => ReactNode;
  footer?: ReactNode;
  id?: string;
  className?: string;
}

/** Accessible search-as-you-type picker (ARIA combobox + listbox, arrow keys, Enter, Escape). */
export function AsyncCombobox<T>({
  label, ariaLabel, compact, error, hint, required, disabled, placeholder = "Search…", path, params, value, onChange, getKey, getLabel, getSub, footer, id, className,
}: ComboProps<T>) {
  const gen = useId();
  const fid = id ?? gen;
  const listId = `${fid}-list`;
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const q = useDebounced(text, 250);
  const box = useRef<HTMLDivElement>(null);
  const { data, isLoading } = useApi<Page<T>>(open && !disabled ? path : null, { params: { ...params, q: q || undefined, limit: 20 } });
  const items = data?.items ?? [];

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  useEffect(() => setActive(0), [q, open]);

  const choose = (v: T | null) => { onChange(v); setText(""); setOpen(false); };

  return (
    <div ref={box} className={clsx("relative", className)}>
      {label && (
        <label htmlFor={fid} className="mb-1.5 block text-sm font-medium text-ink">
          {label}{required && <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>}
        </label>
      )}
      <div className="relative">
        <input
          id={fid} role="combobox" aria-label={label ? undefined : ariaLabel} aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-invalid={error ? true : undefined}
          aria-activedescendant={open && items[active] ? `${fid}-opt-${active}` : undefined} autoComplete="off" disabled={disabled}
          placeholder={value ? undefined : placeholder}
          className={clsx(
            "block w-full rounded-md border bg-white text-sm text-ink placeholder:text-muted/70 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-canvas disabled:text-muted",
            compact ? "h-9 px-2.5 pr-12" : "h-10 px-3 pr-16",
            error ? "border-danger-600" : "border-line", value && !open && "font-medium",
          )}
          value={open ? text : value ? getLabel(value) : ""}
          onFocus={() => setOpen(true)}
          onChange={(e) => { setText(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, Math.max(items.length - 1, 0))); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter" && open && items[active]) { e.preventDefault(); choose(items[active]); }
            else if (e.key === "Escape") { setOpen(false); }
          }}
        />
        <div className="absolute inset-y-0 right-2 flex items-center gap-1">
          {isLoading && open && <Loader2 size={14} className="animate-spin text-muted" aria-hidden />}
          {value && !disabled && (
            <button type="button" aria-label="Clear selection" className="rounded p-1 text-muted hover:text-ink" onClick={() => choose(null)}><X size={14} /></button>
          )}
          <ChevronDown size={14} className="text-muted" aria-hidden />
        </div>
      </div>
      {open && (
        <ul id={listId} role="listbox" aria-label={typeof label === "string" ? label : ariaLabel ?? "Options"}
          className="absolute z-30 mt-1 max-h-72 w-full min-w-72 overflow-auto rounded-md border border-line bg-white py-1 shadow-lg">
          {items.length === 0 && !isLoading && <li className="px-3 py-2 text-sm text-muted">{q ? "No match found." : "Nothing to show yet."}</li>}
          {items.map((it, i) => (
            <li key={getKey(it)} id={`${fid}-opt-${i}`} role="option" aria-selected={value ? getKey(value) === getKey(it) : false}
              onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); choose(it); }}
              className={clsx("cursor-pointer px-3 py-2 text-sm", i === active ? "bg-brand-50" : "")}>
              <span className="block font-medium text-ink">{getLabel(it)}</span>
              {getSub && <span className="block text-xs text-muted">{getSub(it)}</span>}
            </li>
          ))}
          {footer && <li className="border-t border-line-soft px-3 py-2 text-sm" onMouseDown={(e) => e.preventDefault()}>{footer}</li>}
        </ul>
      )}
      {hint && !error && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p role="alert" className="mt-1 text-xs font-medium text-danger-600">{error}</p>}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ typed pickers
export function PartyPicker({ kind, value, onChange, ...rest }: {
  kind: "customer" | "supplier"; value: Party | null; onChange: (p: Party | null) => void;
  label?: ReactNode; error?: string; required?: boolean; disabled?: boolean; footer?: ReactNode; id?: string; className?: string;
}) {
  return (
    <AsyncCombobox<Party>
      path={kind === "customer" ? "/app/customers" : "/app/suppliers"} params={{ active: true }} value={value} onChange={onChange}
      getKey={(p) => p.id} getLabel={(p) => p.name} placeholder={kind === "customer" ? "Search customers…" : "Search suppliers…"}
      getSub={(p) => [p.gstin ?? (p.gst_treatment === "unregistered" ? "Unregistered" : null), p.state_name].filter(Boolean).join(" · ")} {...rest}
    />
  );
}

export function ItemPicker({ value, onChange, ...rest }: {
  value: Item | null; onChange: (i: Item | null) => void; label?: ReactNode; error?: string; disabled?: boolean; footer?: ReactNode; id?: string; className?: string;
  ariaLabel?: string; compact?: boolean;
}) {
  return (
    <AsyncCombobox<Item>
      path="/app/items" params={{ active: true }} value={value} onChange={onChange} getKey={(i) => i.id} getLabel={(i) => i.name}
      placeholder="Search items…" getSub={(i) => [i.hsn_sac ? `${i.kind === "service" ? "SAC" : "HSN"} ${i.hsn_sac}` : null, `GST ${i.gst_rate}%`, i.sku].filter(Boolean).join(" · ")} {...rest}
    />
  );
}

export function LedgerPicker({ value, onChange, cashBank, nature, includeParties = false, ...rest }: {
  value: Ledger | null; onChange: (l: Ledger | null) => void; cashBank?: boolean; nature?: string; includeParties?: boolean;
  label?: ReactNode; error?: string; required?: boolean; disabled?: boolean; footer?: ReactNode; id?: string; className?: string; placeholder?: string;
}) {
  return (
    <AsyncCombobox<Ledger>
      path="/app/ledgers" params={{ active: true, cash_bank: cashBank || undefined, nature, include_parties: includeParties }} value={value} onChange={onChange}
      getKey={(l) => l.id} getLabel={(l) => l.name} getSub={(l) => l.group.name} {...rest}
    />
  );
}
