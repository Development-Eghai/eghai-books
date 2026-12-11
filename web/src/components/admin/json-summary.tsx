"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

function short(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v.length > 36 ? v.slice(0, 36) + "…" : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.length}]`;
  return "{…}";
}

/** Compact one-line preview of an audit/event summary with an expandable, readable JSON view. */
export function JsonSummary({ value, preview = 3, emptyText = "—" }: { value: Record<string, unknown> | null | undefined; preview?: number; emptyText?: string }) {
  const [open, setOpen] = useState(false);
  const entries = value ? Object.entries(value) : [];
  if (entries.length === 0) return <span className="text-muted">{emptyText}</span>;
  const line = entries.slice(0, preview).map(([k, v]) => `${k}: ${short(v)}`).join(" · ") + (entries.length > preview ? " …" : "");
  return (
    <div className="max-w-[460px] text-[13px]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="group inline-flex max-w-full items-start gap-1 text-left text-ink-soft hover:text-ink"
      >
        <span className="break-words">{line}</span>
        {open ? <ChevronUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" /> : <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />}
        <span className="sr-only">{open ? "Hide details" : "Show details"}</span>
      </button>
      {open && (
        <pre className="mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-canvas p-2.5 font-mono text-xs leading-relaxed text-ink">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  );
}
