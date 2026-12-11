"use client";

import { CheckCircle2, Info, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/button";
import { useDebounced } from "@/components/ui/layout";
import { post } from "@/lib/api";
import { RELAXED_TYPES, normaliseGstin } from "./gst-schema";

export interface GstinCheckResult {
  valid: boolean;
  gstin: string;
  errors: string[];
  state_code: string | null;
  state_name: string | null;
  pan: string | null;
  entity_type: string | null;
  scope: string;
  notice: string;
}

type Outcome = { key: string; data?: GstinCheckResult; unavailable?: boolean };

/**
 * Live GSTIN check (POST /public/gstin/check). It is a FORMAT, STATE-CODE and CHECK-DIGIT check only, so the wording
 * never says "verified": the server's notice (the registration may not be active on the GST portal) is always shown.
 */
export function GstinCheck({ gstin, registrationType, onResult }: { gstin: string; registrationType: string; onResult: (r: GstinCheckResult | null) => void }) {
  const normalised = normaliseGstin(gstin);
  const settled = useDebounced(normalised, 500);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const settledKey = `${settled}|${registrationType}`;

  useEffect(() => {
    if (settled.length !== 15 || !registrationType) return;
    const ac = new AbortController();
    post<GstinCheckResult>("/public/gstin/check", { gstin: settled, registration_type: registrationType }, { signal: ac.signal })
      .then((data) => {
        setOutcome({ key: settledKey, data });
        onResult(data);
      })
      .catch(() => {
        if (ac.signal.aborted) return;
        setOutcome({ key: settledKey, unavailable: true });
        onResult(null);
      });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledKey]);

  useEffect(() => {
    if (normalised.length !== 15) onResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalised.length]);

  if (normalised.length === 0) return null;
  if (normalised.length !== 15) {
    return <p className="mt-1.5 text-xs text-muted" aria-live="polite">A GSTIN has 15 characters — {normalised.length} typed so far.</p>;
  }
  const current = outcome && outcome.key === `${normalised}|${registrationType}` ? outcome : null;
  const relaxed = RELAXED_TYPES.has(registrationType);

  return (
    <div className="mt-1.5 text-xs" aria-live="polite">
      {!current && (
        <p className="flex items-center gap-1.5 text-muted"><Spinner className="h-3.5 w-3.5" /> Checking the format and check digit…</p>
      )}
      {current?.unavailable && (
        <p className="flex items-start gap-1.5 text-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>The live check is not available right now. The GSTIN is checked again when you continue.</span>
        </p>
      )}
      {current?.data?.valid && (
        <p className="flex items-start gap-1.5 font-medium text-brand-700">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {relaxed ? "Format OK (check-digit rules do not apply to this type)" : "Format and check-digit OK"}
            {current.data.state_name && <span className="font-normal text-ink-soft"> · {current.data.state_name} ({current.data.state_code})</span>}
            {current.data.entity_type && <span className="font-normal text-ink-soft"> · PAN type: {current.data.entity_type}</span>}
          </span>
        </p>
      )}
      {current?.data && !current.data.valid && (
        <ul className="space-y-0.5 font-medium text-danger-700">
          {current.data.errors.map((m) => (
            <li key={m} className="flex items-start gap-1.5"><XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>{m}</span></li>
          ))}
        </ul>
      )}
      {current?.data && <p className="mt-1 text-muted">{current.data.notice}</p>}
    </div>
  );
}
