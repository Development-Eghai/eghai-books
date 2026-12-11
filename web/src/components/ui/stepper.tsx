"use client";

import clsx from "clsx";
import { forwardRef, useCallback, useEffect, useRef, type InputHTMLAttributes, type KeyboardEvent, type RefObject } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

/**
 * Up / down arrows for number fields, used across the app. The ▲▼ buttons and the keyboard (↑ / ↓, Shift = ×10) change
 * the value in exact decimal steps (no floating point), never below `min` (0 by default) or above `max`. With `stops`
 * (e.g. GST rates) the arrows move to the next / previous stop instead.
 *
 * The new value is written into the <input> as if typed (native setter + input event), so it works the same for
 * controlled inputs and for react-hook-form `register` inputs, and the field's own filtering still applies.
 */
export interface StepOpts { step?: number; min?: number; max?: number; decimals?: number; stops?: readonly string[] }

function toScaled(v: string, dp: number): bigint | null {
  const s = v.trim().replace(/,/g, "");
  if (s === "") return 0n;
  if (!/^-?\d*(\.\d*)?$/.test(s) || s === "." || s === "-") return null;
  const neg = s.startsWith("-");
  const [w, f = ""] = (neg ? s.slice(1) : s).split(".");
  const n = BigInt(w || "0") * 10n ** BigInt(dp) + BigInt((f + "0".repeat(dp)).slice(0, dp) || "0");
  return neg ? -n : n;
}

function fromScaled(n: bigint, dp: number): string {
  const neg = n < 0n;
  const a = neg ? -n : n;
  const base = 10n ** BigInt(dp);
  const frac = dp ? String(a % base).padStart(dp, "0").replace(/0+$/, "") : "";
  return `${neg ? "-" : ""}${a / base}${frac ? `.${frac}` : ""}`;
}

/** The value one step up (dir 1) or down (dir -1) from `current`, or null when it cannot move. */
export function nextValue(current: string, dir: 1 | -1, big: boolean, o: StepOpts = {}): string | null {
  const dp = o.decimals ?? 4;
  const cur = toScaled(current, dp);
  if (cur === null) return null;
  const scale = (x: number) => toScaled(String(x), dp)!;
  let next: bigint;
  if (o.stops?.length) {
    const stops = o.stops.map((s) => toScaled(s, dp)!).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const found = dir > 0 ? stops.find((s) => s > cur) : [...stops].reverse().find((s) => s < cur);
    if (found === undefined) return null;
    next = found;
  } else {
    next = cur + BigInt(dir) * scale((o.step ?? 1) * (big ? 10 : 1));
  }
  const min = o.min ?? 0;
  if (next < scale(min)) next = scale(min);
  if (o.max !== undefined && next > scale(o.max)) next = scale(o.max);
  if (next === cur && current.trim() !== "") return null;
  return fromScaled(next, dp);
}

/** Write a value into an input as if the user typed it, so React (and react-hook-form) see a normal change. */
export function typeInto(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

export function stepBy(el: HTMLInputElement | null, dir: 1 | -1, big: boolean, o: StepOpts) {
  if (!el || el.disabled || el.readOnly) return;
  const v = nextValue(el.value, dir, big, o);
  if (v !== null) typeInto(el, v);
}

/** onKeyDown for a stepping field: ↑ / ↓ step, Shift+↑ / Shift+↓ step by 10. Returns true when it handled the key. */
export function handleStepKey(e: KeyboardEvent<HTMLInputElement>, o: StepOpts): boolean {
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return false;
  if (e.altKey || e.ctrlKey || e.metaKey) return false;
  e.preventDefault();
  stepBy(e.currentTarget, e.key === "ArrowUp" ? 1 : -1, e.shiftKey, o);
  return true;
}

/** The ▲▼ buttons, drawn inside the right edge of a field (its input needs right padding: `pr-6`). Hold to repeat. */
export function StepButtons({ target, o, size = "md", className }: { target: RefObject<HTMLInputElement | null>; o: StepOpts; size?: "sm" | "md"; className?: string }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = useCallback(() => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } }, []);
  useEffect(() => stop, [stop]);
  const press = (dir: 1 | -1) => (ev: React.PointerEvent) => {
    ev.preventDefault();                       // keep the caret / focus where it is
    const el = target.current;
    if (!el || el.disabled) return;
    el.focus();
    stepBy(el, dir, ev.shiftKey, o);
    const repeat = (delay: number) => { timer.current = setTimeout(() => { stepBy(target.current, dir, false, o); repeat(60); }, delay); };
    repeat(400);
  };
  const btn = "flex flex-1 items-center justify-center text-muted hover:bg-brand-50 hover:text-brand-700 active:bg-brand-100";
  const icon = size === "sm" ? 11 : 13;
  return (
    <span aria-hidden="true" className={clsx("absolute inset-y-px right-px flex w-5 flex-col overflow-hidden rounded-r-[5px] border-l border-line-soft bg-white", className)}>
      <button type="button" tabIndex={-1} className={btn} onPointerDown={press(1)} onPointerUp={stop} onPointerLeave={stop} title="Increase (↑)">
        <ChevronUp size={icon} strokeWidth={2.5} />
      </button>
      <button type="button" tabIndex={-1} className={clsx(btn, "border-t border-line-soft")} onPointerDown={press(-1)} onPointerUp={stop} onPointerLeave={stop} title="Decrease (↓)">
        <ChevronDown size={icon} strokeWidth={2.5} />
      </button>
    </span>
  );
}

/** A bare <input> with steppers (for dense tables). Pass the usual input props plus `stepper`. */
export const StepInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { stepper: StepOpts; wrapperClassName?: string }>(
  function StepInput({ stepper, wrapperClassName, className, onKeyDown, ...rest }, ref) {
    const inner = useRef<HTMLInputElement | null>(null);
    const setRef = (el: HTMLInputElement | null) => {
      inner.current = el;
      if (typeof ref === "function") ref(el); else if (ref) ref.current = el;
    };
    return (
      <span className={clsx("relative block", wrapperClassName)}>
        <input ref={setRef} className={clsx(className, "step-field pr-6")} onKeyDown={(e) => { if (!handleStepKey(e, stepper)) onKeyDown?.(e); }} {...rest} />
        {!rest.disabled && <StepButtons target={inner} o={stepper} size="sm" />}
      </span>
    );
  },
);
