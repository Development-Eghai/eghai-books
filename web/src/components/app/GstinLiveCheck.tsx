"use client";

import { CheckCircle2, Info, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/button";
import { useDebounced } from "@/components/ui/layout";
import { post } from "@/lib/api";
import type { GstinCheck } from "./types";

/** Registration types whose identifiers do not follow the regular GSTIN layout (server applies a relaxed check). */
export const RELAXED_TYPES = new Set(["tds_deductor", "tcs_collector", "uin_holder"]);
/** Types that file periodic GST returns (the server defaults a filing frequency for these). */
export const FILING_TYPES = new Set(["regular", "composition", "sez_unit", "sez_developer", "casual_taxable_person", "non_resident_taxable_person"]);

export const normaliseGstin = (v: string) => v.replace(/\s+/g, "").toUpperCase();

type Outcome = { key: string; data?: GstinCheck; unavailable?: boolean };

/**
 * Live GSTIN check (`POST /public/gstin/check`). This is a FORMAT, STATE-CODE and CHECK-DIGIT check only: the wording never
 * says "verified", and the server's notice (it does not confirm the registration is active on the GST portal) is ALWAYS shown.
 */
export function GstinLiveCheck({
  gstin, registrationType, onResult,
}: { gstin: string; registrationType: string; onResult: (r: GstinCheck | null) => void }) {
  const normalised = normaliseGstin(gstin);
  const settled = useDebounced(normalised, 450);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const report = useRef(onResult);
  useEffect(() => { report.current = onResult; });
  const key = `${settled}|${registrationType}`;

  useEffect(() => {
    if (settled.length !== 15 || !registrationType) return;
    const ac = new AbortController();
    post<GstinCheck>("/public/gstin/check", { gstin: settled, registration_type: registrationType }, { signal: ac.signal })
      .then((data) => { setOutcome({ key, data }); report.current(data); })
      .catch(() => { if (!ac.signal.aborted) { setOutcome({ key, unavailable: true }); report.current(null); } });
    return () => ac.abort();
  }, [key, settled, registrationType]);

  useEffect(() => { if (normalised.length !== 15) report.current(null); }, [normalised.length]);

  if (normalised.length === 0) return null;
  if (normalised.length !== 15) {
    return <p className="mt-1.5 text-xs text-muted" aria-live="polite">A GSTIN has 15 characters. {normalised.length} typed so far.</p>;
  }
  const current = outcome && outcome.key === `${normalised}|${registrationType}` ? outcome : null;
  const relaxed = RELAXED_TYPES.has(registrationType);

  return (
    <div className="mt-1.5 text-xs" aria-live="polite">
      {!current && <p className="flex items-center gap-1.5 text-muted"><Spinner className="h-3.5 w-3.5" /> Checking the format and check digit…</p>}
      {current?.unavailable && (
        <p className="flex items-start gap-1.5 text-muted"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />The live check is not available right now. The GSTIN is checked again when you save.</p>
      )}
      {current?.data?.valid && (
        <p className="flex items-start gap-1.5 font-medium text-brand-700">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            {relaxed ? "Format OK (check-digit rules do not apply to this type)" : "Format and check-digit OK"}
            {current.data.state_name && <span className="font-normal text-ink-soft"> · {current.data.state_name} ({current.data.state_code})</span>}
            {current.data.entity_type && <span className="font-normal text-ink-soft"> · PAN type: {current.data.entity_type}</span>}
          </span>
        </p>
      )}
      {current?.data && !current.data.valid && (
        <ul className="space-y-0.5 font-medium text-danger-700">
          {current.data.errors.map((m) => <li key={m} className="flex items-start gap-1.5"><XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /><span>{m}</span></li>)}
        </ul>
      )}
      {current?.data && <p className="mt-1 text-muted">{current.data.notice}</p>}
    </div>
  );
}
