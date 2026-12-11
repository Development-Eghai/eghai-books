"use client";

import clsx from "clsx";
import { Check, Eye, EyeOff, Minus } from "lucide-react";
import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Field } from "@/components/ui/form";

/* Mirrors backend/app/core/security.py::password_problems. The browser check is a convenience; the server decides. */
const COMMON = new Set([
  "password", "password1", "password12", "password123", "qwerty123", "qwertyuiop", "12345678", "123456789",
  "1234567890", "iloveyou1", "admin123", "welcome1", "welcome123", "letmein123", "abc12345", "india@123",
  "eghai123", "eghai@123", "books123", "passw0rd", "p@ssw0rd", "changeme1", "test@1234", "qwerty@123",
]);

export interface PasswordContext {
  email?: string;
  name?: string;
}

export interface PasswordRule {
  id: string;
  label: string;
  ok: boolean;
}

export function passwordRules(password: string, ctx: PasswordContext = {}): PasswordRule[] {
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  const low = password.toLowerCase();
  const common = COMMON.has(low) || /^(.)\1{5,}$/.test(password);
  const rules: PasswordRule[] = [
    { id: "length", label: "At least 10 characters", ok: password.length >= 10 && password.length <= 128 },
    { id: "classes", label: "Three of: lowercase, uppercase, number, symbol", ok: classes >= 3 },
    { id: "common", label: "Not a common or repetitive password", ok: password.length > 0 && !common },
  ];
  const local = (ctx.email ?? "").split("@")[0].toLowerCase();
  const nameParts = (ctx.name ?? "").toLowerCase().split(/\s+/).filter((p) => p.length >= 4);
  if (ctx.email !== undefined || ctx.name !== undefined) {
    const personal = (local.length >= 4 && low.includes(local)) || nameParts.some((p) => low.includes(p));
    rules.push({ id: "personal", label: "Does not contain your name or email name", ok: password.length > 0 && !personal });
  }
  return rules;
}

/** First failing rule as a sentence, or null when the password is acceptable. */
export function passwordProblem(password: string, ctx: PasswordContext = {}): string | null {
  const bad = passwordRules(password, ctx).find((r) => !r.ok);
  if (!bad) return null;
  return {
    length: "Use at least 10 characters.",
    classes: "Mix at least three of: lowercase, uppercase, numbers, symbols.",
    common: "This password is too common or too simple.",
    personal: "Do not include your name or email name in the password.",
  }[bad.id] ?? "Choose a stronger password.";
}

/** Live checklist under a password field. Purely informational (the server is authoritative). */
export function PasswordHint({ password, ctx, id }: { password: string; ctx?: PasswordContext; id?: string }) {
  const rules = passwordRules(password, ctx);
  const met = rules.filter((r) => r.ok).length;
  const started = password.length > 0;
  const strength = !started ? "" : met < rules.length ? "Not strong enough yet" : password.length >= 14 ? "Strong" : "Good";
  return (
    <div id={id} className="mt-2 rounded-md bg-canvas px-3 py-2.5">
      <div className="flex items-center gap-3">
        <div className="flex flex-1 gap-1" aria-hidden="true">
          {rules.map((r, i) => (
            <span key={r.id} className={clsx("h-1.5 flex-1 rounded-full", i < met ? (met === rules.length ? "bg-brand-600" : "bg-warn-600") : "bg-line")} />
          ))}
        </div>
        <span className="min-w-28 text-right text-xs font-medium text-ink-soft" aria-live="polite">{strength}</span>
      </div>
      <ul className="mt-2 space-y-1" aria-label="Password requirements">
        {rules.map((r) => (
          <li key={r.id} className={clsx("flex items-start gap-2 text-xs", r.ok ? "text-brand-700" : "text-muted")}>
            {r.ok ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Minus className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            <span>
              {r.label}
              <span className="sr-only">{r.ok ? " — met" : " — not met yet"}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const control =
  "block h-10 w-full rounded-md border bg-white pl-3 pr-11 text-sm text-ink placeholder:text-muted/70 transition-colors " +
  "focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-canvas disabled:text-muted";

interface PasswordFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  /** Extra element rendered under the field (e.g. the strength checklist). */
  below?: ReactNode;
}

/** Password input with a show/hide toggle. Works with react-hook-form's `register`. */
export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(function PasswordField(
  { label, hint, error, required, below, className, id, ...rest }, ref,
) {
  const gen = useId();
  const fid = id ?? gen;
  const [shown, setShown] = useState(false);
  return (
    <div className={className}>
      <Field id={fid} label={label} hint={hint} error={error} required={required}>
        <div className="relative">
          <input
            ref={ref} id={fid} type={shown ? "text" : "password"} required={required}
            aria-invalid={error ? true : undefined} aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined}
            className={clsx(control, error ? "border-danger-600" : "border-line")} autoCapitalize="none" spellCheck={false} {...rest}
          />
          <button
            type="button" onClick={() => setShown((s) => !s)} aria-pressed={shown}
            aria-label={shown ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted hover:text-ink"
          >
            {shown ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </Field>
      {below}
    </div>
  );
});
