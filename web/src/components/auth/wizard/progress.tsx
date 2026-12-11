"use client";

import clsx from "clsx";
import { Check } from "lucide-react";
import { WIZARD_STEPS, stepIndex, type WizardStepKey } from "./types";

interface Props {
  current: WizardStepKey;
  /** Furthest step the server says the user has reached. */
  reached: WizardStepKey;
  onGo: (step: WizardStepKey) => void;
}

/** Vertical step list (desktop). Completed business steps can be revisited; account and verify are one-way. */
export function StepRail({ current, reached, onGo }: Props) {
  const cur = stepIndex(current);
  const top = stepIndex(reached);
  return (
    <nav aria-label="Registration progress">
      <ol className="space-y-1">
        {WIZARD_STEPS.map((s, i) => {
          const done = i < top;
          const isCurrent = i === cur;
          const clickable = !isCurrent && i >= 2 && i <= top;
          const body = (
            <>
              <span
                className={clsx(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                  isCurrent ? "border-brand-600 bg-brand-600 text-white" : done ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-white text-muted",
                )}
                aria-hidden="true"
              >
                {done && !isCurrent ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <span className="min-w-0 text-left">
                <span className={clsx("block text-sm font-medium", isCurrent ? "text-ink" : done ? "text-ink-soft" : "text-muted")}>{s.label}</span>
                <span className="block text-xs text-muted">{s.hint}</span>
              </span>
            </>
          );
          const cls = clsx("flex w-full items-center gap-3 rounded-md px-2 py-2", isCurrent && "bg-white shadow-[var(--shadow-card)] ring-1 ring-line");
          return (
            <li key={s.key}>
              {clickable ? (
                <button type="button" onClick={() => onGo(s.key)} className={clsx(cls, "hover:bg-white")}>
                  {body}
                  <span className="sr-only">{done ? " (completed, press to review)" : ""}</span>
                </button>
              ) : (
                <div className={cls} aria-current={isCurrent ? "step" : undefined}>
                  {body}
                  {done && !isCurrent && <span className="sr-only">(completed)</span>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Compact progress for phones and tablets. */
export function MobileProgress({ current }: { current: WizardStepKey }) {
  const i = stepIndex(current);
  const total = WIZARD_STEPS.length;
  return (
    <div className="mb-6 md:hidden">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-semibold text-ink">Step {i + 1} of {total}</span>
        <span className="text-muted">{WIZARD_STEPS[i].label}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={i + 1} aria-label="Registration progress">
        <div className="h-full rounded-full bg-brand-600 transition-[width]" style={{ width: `${((i + 1) / total) * 100}%` }} />
      </div>
    </div>
  );
}
