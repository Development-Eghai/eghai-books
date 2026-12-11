"use client";

import { useRef, useState } from "react";
import { ScanBarcode } from "lucide-react";
import { ApiError, get } from "@/lib/api";
import type { Item } from "@/lib/books/types";

/**
 * Barcode entry for invoices and bills. A USB or Bluetooth barcode scanner "types" the code and presses Enter, so no
 * driver or POS connection is needed: scan into this box and the item is added (or its quantity goes up by one).
 * Focus stays here, so you can scan one product after another.
 */
export function ScanBox({ id, onItem, disabled }: { id: string; onItem: (item: Item) => string | null; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function lookup() {
    const c = code.trim();
    if (!c || busy) return;
    setBusy(true);
    try {
      const item = await get<Item>("/app/items/by-barcode", { params: { code: c } });
      const text = onItem(item);
      setMsg(text ? { ok: true, text } : { ok: false, text: "The document already has the most lines allowed." });
      setCode("");
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError ? e.message : "Could not look up the barcode. Try again." });
      ref.current?.select();
    } finally {
      setBusy(false);
      ref.current?.focus();
    }
  }

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      <label htmlFor={id} className="sr-only">Scan a barcode</label>
      <div className="relative w-full sm:w-80">
        <ScanBarcode size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          ref={ref} id={id} value={code} disabled={disabled} autoComplete="off" spellCheck={false} inputMode="text" maxLength={64}
          placeholder="Scan or type a barcode, then Enter"
          onChange={(e) => { setCode(e.target.value); if (msg) setMsg(null); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void lookup(); } }}
          className="h-9 w-full rounded-md border border-line bg-white pl-8 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 disabled:bg-canvas"
        />
      </div>
      <p aria-live="polite" className={msg ? (msg.ok ? "text-xs font-medium text-brand-700" : "text-xs font-medium text-danger-600") : "text-xs text-muted"}>
        {msg ? msg.text : busy ? "Looking up…" : "Works with any USB or Bluetooth barcode scanner."}
      </p>
    </div>
  );
}
