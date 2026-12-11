"use client";

import clsx from "clsx";
import { forwardRef, useId, useRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

import { StepButtons, handleStepKey, type StepOpts } from "./stepper";

const control =
  "block w-full rounded-md border bg-white px-3 text-sm text-ink placeholder:text-muted/70 transition-colors " +
  "focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-canvas disabled:text-muted";

interface FieldShellProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  className?: string;
}

/** Label + control + hint + error with correct aria wiring. Use the typed wrappers below. */
export function Field({
  id, label, hint, error, required, className, children,
}: FieldShellProps & { id: string; children: ReactNode }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
          {label}
          {required && <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {hint && !error && <p id={`${id}-hint`} className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-err`} role="alert" className="mt-1 text-xs font-medium text-danger-600">{error}</p>}
    </div>
  );
}

function aria(id: string, error?: string, hint?: ReactNode) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-err` : hint ? `${id}-hint` : undefined } as const;
}

export const Input = forwardRef<HTMLInputElement, FieldShellProps & InputHTMLAttributes<HTMLInputElement> & {
  /** Up / down arrows (buttons and ↑ / ↓ keys) for number fields. */
  stepper?: StepOpts;
}>(function Input(
  { label, hint, error, required, className, id, stepper, onKeyDown, ...rest }, ref,
) {
  const gen = useId();
  const fid = id ?? gen;
  const inner = useRef<HTMLInputElement | null>(null);
  const setRef = (el: HTMLInputElement | null) => {
    inner.current = el;
    if (typeof ref === "function") ref(el); else if (ref) ref.current = el;
  };
  const input = (
    <input ref={setRef} id={fid} required={required} className={clsx(control, "h-10", stepper && "step-field pr-7", error ? "border-danger-600" : "border-line")}
      {...aria(fid, error, hint)} {...rest}
      onKeyDown={stepper ? (e) => { if (!handleStepKey(e, stepper)) onKeyDown?.(e); } : onKeyDown} />
  );
  return (
    <Field id={fid} label={label} hint={hint} error={error} required={required} className={className}>
      {stepper ? <div className="relative">{input}{!rest.disabled && <StepButtons target={inner} o={stepper} />}</div> : input}
    </Field>
  );
});

export const Select = forwardRef<HTMLSelectElement, FieldShellProps & SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { label, hint, error, required, className, id, children, ...rest }, ref,
) {
  const gen = useId();
  const fid = id ?? gen;
  return (
    <Field id={fid} label={label} hint={hint} error={error} required={required} className={className}>
      <select ref={ref} id={fid} required={required} className={clsx(control, "h-10 pr-8", error ? "border-danger-600" : "border-line")} {...aria(fid, error, hint)} {...rest}>
        {children}
      </select>
    </Field>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, FieldShellProps & TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { label, hint, error, required, className, id, rows = 3, ...rest }, ref,
) {
  const gen = useId();
  const fid = id ?? gen;
  return (
    <Field id={fid} label={label} hint={hint} error={error} required={required} className={className}>
      <textarea ref={ref} id={fid} rows={rows} required={required} className={clsx(control, "py-2", error ? "border-danger-600" : "border-line")} {...aria(fid, error, hint)} {...rest} />
    </Field>
  );
});

export const Checkbox = forwardRef<HTMLInputElement, { label: ReactNode; hint?: ReactNode; error?: string; className?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(
  function Checkbox({ label, hint, error, className, id, ...rest }, ref) {
    const gen = useId();
    const fid = id ?? gen;
    return (
      <div className={className}>
        <label htmlFor={fid} className="flex cursor-pointer items-start gap-2.5 text-sm text-ink">
          <input ref={ref} id={fid} type="checkbox" className="mt-0.5 h-4 w-4 rounded border-line text-brand-600 accent-brand-600 focus:ring-brand-300" {...aria(fid, error, hint)} {...rest} />
          <span>
            {label}
            {hint && <span className="block text-xs text-muted">{hint}</span>}
          </span>
        </label>
        {error && <p id={`${fid}-err`} role="alert" className="mt-1 text-xs font-medium text-danger-600">{error}</p>}
      </div>
    );
  },
);

/** Segmented yes/no or small-choice control rendered as radio inputs (keyboard accessible). */
export function RadioGroup<T extends string>({
  name, value, onChange, options, label, error, className,
}: {
  name: string; value: T | undefined; onChange: (v: T) => void; label?: ReactNode; error?: string; className?: string;
  options: { value: T; label: ReactNode; hint?: ReactNode }[];
}) {
  return (
    <fieldset className={className}>
      {label && <legend className="mb-1.5 text-sm font-medium text-ink">{label}</legend>}
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className={clsx(
            "flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm transition-colors",
            value === o.value ? "border-brand-600 bg-brand-50" : "border-line bg-white hover:bg-canvas",
          )}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-0.5 accent-brand-600" />
            <span>{o.label}{o.hint && <span className="block text-xs text-muted">{o.hint}</span>}</span>
          </label>
        ))}
      </div>
      {error && <p role="alert" className="mt-1 text-xs font-medium text-danger-600">{error}</p>}
    </fieldset>
  );
}
