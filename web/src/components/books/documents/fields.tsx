"use client";

import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { StepButtons, handleStepKey, type StepOpts } from "@/components/ui/stepper";
import { Loader2 } from "lucide-react";
import { Input, Textarea } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { Alert, Modal } from "@/components/ui/layout";

type InputProps = ComponentProps<typeof Input>;

/**
 * A text input that only accepts a plain decimal (digits and at most one point, at most `decimals` places) and keeps the value
 * as a STRING. Like `MoneyInput` in books/shared, but it forwards extra props (`list`, `onKeyDown`...) to the <input>.
 */
export function DecimalField({ value, onChange, decimals = 2, placeholder = "0", stepper, ...rest }: Omit<InputProps, "value" | "onChange" | "type" | "stepper"> & {
  value: string; onChange: (v: string) => void; decimals?: number; stepper?: StepOpts | false;
}) {
  const re = useMemo(() => new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`), [decimals]);
  return (
    <Input
      inputMode="decimal" autoComplete="off" placeholder={placeholder} value={value} stepper={stepper === false ? undefined : { decimals, ...stepper }}
      onChange={(e) => { const v = e.target.value.replace(/,/g, ""); if (re.test(v)) onChange(v); }} {...rest}
    />
  );
}

/** Shared look of a bare <input>/<select> used inside composite controls. */
export const bareControl =
  "block h-10 w-full rounded-md border bg-white px-3 text-sm text-ink placeholder:text-muted/70 transition-colors " +
  "focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-canvas disabled:text-muted";

export function Busy({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted" role="status">
      <Loader2 size={12} className="animate-spin" aria-hidden /> {label}
    </span>
  );
}

/** Asks for a reason (5 to 300 characters) before cancelling something. The server's refusal (for example 409) is shown inside. */
export function ReasonModal({
  open, title, description, intro, confirmLabel, loading, error, onClose, onConfirm,
}: {
  open: boolean; title: string; description?: ReactNode; intro?: ReactNode; confirmLabel: string; loading: boolean; error: string | null;
  onClose: () => void; onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (open) { setReason(""); setTouched(false); } }, [open]);
  const trimmed = reason.trim();
  const tooShort = trimmed.length < 5;
  return (
    <Modal
      open={open} onClose={onClose} title={title} description={description} size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>Keep it</Button>
          <Button variant="danger" loading={loading} onClick={() => { setTouched(true); if (!tooShort) onConfirm(trimmed); }}>{confirmLabel}</Button>
        </>
      }
    >
      <div className="space-y-3">
        {intro && <div className="text-sm text-ink-soft">{intro}</div>}
        {error && <Alert tone="danger" title="This could not be cancelled">{error}</Alert>}
        <Textarea
          label="Reason" required rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)}
          hint="At least 5 characters. The reason is kept with the record."
          error={touched && tooShort ? "Enter a reason of at least 5 characters." : undefined}
        />
      </div>
    </Modal>
  );
}

/** One discount box: type the number, the button on its right switches between % and ₹ (clears the number). */
export function DiscountBox({ id, kind, value, error, onKind, onValue, label, className }: {
  id: string; kind: "percent" | "amount"; value: string; error?: string; label: string; className?: string;
  onKind: (k: "percent" | "amount") => void; onValue: (v: string) => void;
}) {
  const re = kind === "percent" ? /^\d*(\.\d{0,3})?$/ : /^\d*(\.\d{0,2})?$/;
  const ref = useRef<HTMLInputElement | null>(null);
  const steps: StepOpts = kind === "percent" ? { decimals: 3, max: 100 } : { decimals: 2 };
  return (
    <div className={className}>
      <div className={`flex h-9 items-stretch overflow-hidden rounded-md border bg-white focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-200 ${error ? "border-danger-600" : "border-line"}`}>
        <span className="relative flex min-w-0 flex-1">
          <input
            ref={ref} id={id} inputMode="decimal" autoComplete="off" placeholder="0" value={value} aria-label={label} aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err` : undefined}
            className="min-w-0 flex-1 bg-transparent py-0 pl-2 pr-6 text-right text-sm tabular-nums text-ink placeholder:text-muted/60 focus:outline-none"
            onKeyDown={(e) => handleStepKey(e, steps)}
            onChange={(e) => { const v = e.target.value.replace(/,/g, ""); if (re.test(v)) onValue(v); }}
          />
          <StepButtons target={ref} o={steps} size="sm" className="!inset-y-0 !right-0 rounded-none" />
        </span>
        <button
          type="button" onClick={() => onKind(kind === "percent" ? "amount" : "percent")}
          title={kind === "percent" ? "Discount in %. Click to enter it in ₹" : "Discount in ₹. Click to enter it in %"}
          aria-label={`Discount is in ${kind === "percent" ? "percent" : "rupees"}. Switch to ${kind === "percent" ? "rupees" : "percent"}`}
          className="w-8 shrink-0 border-l border-line bg-canvas text-sm font-semibold text-ink-soft hover:bg-brand-50 hover:text-brand-700 focus:outline-none focus-visible:bg-brand-50"
        >
          {kind === "percent" ? "%" : "₹"}
        </button>
      </div>
      {error && <p id={`${id}-err`} role="alert" className="mt-1 text-xs font-medium text-danger-600">{error}</p>}
    </div>
  );
}
