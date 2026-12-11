import clsx from "clsx";
import type { ReactNode } from "react";

/**
 * Usage versus a plan limit. `max === null` means Unlimited (no bar, never "full"). Values are plain numbers from the
 * licence engine; `format` only changes how they read (e.g. MB -> GB).
 */
export function UsageMeter({
  label, used, max, format = (n) => String(n), hint,
}: { label: string; used: number; max: number | null | undefined; format?: (n: number) => string; hint?: ReactNode }) {
  const unlimited = max === null || max === undefined;
  const pct = unlimited ? 0 : max === 0 ? (used > 0 ? 100 : 0) : Math.min(100, Math.round((used / max) * 100));
  const over = !unlimited && used > (max as number); // beyond the limit (e.g. after a plan change)
  const near = !unlimited && !over && pct >= 80; // at or close to the limit: worth noticing, not an error
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="num text-sm text-ink-soft">
          <span className="font-semibold text-ink">{format(used)}</span> of {unlimited ? "Unlimited" : format(max as number)}
        </p>
      </div>
      {!unlimited && (
        <div
          className="mt-1.5 h-2 overflow-hidden rounded-full bg-line-soft"
          role="progressbar" aria-label={`${label} used`} aria-valuemin={0} aria-valuemax={max as number} aria-valuenow={Math.min(used, max as number)}
          aria-valuetext={`${format(used)} of ${format(max as number)}`}
        >
          <div className={clsx("h-full rounded-full", over ? "bg-danger-600" : near ? "bg-warn-600" : "bg-brand-600")} style={{ width: `${pct}%` }} />
        </div>
      )}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
