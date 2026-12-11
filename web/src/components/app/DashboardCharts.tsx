"use client";

import { useState, type ReactNode } from "react";
import { fmtMoney, isNegative } from "@/components/books/reports/format";

/**
 * Small, dependency-free charts for the dashboard. The figures themselves always come from the server as exact decimal
 * strings and are printed as text; numbers are converted to floats only to size the bars.
 *
 * Series colours (validated categorical pair, blue / orange: CVD ΔE 26.6, normal ΔE 35.2). Orange is below 3:1 on
 * white, so every chart also carries a legend, a hover tooltip and a table view (relief rule).
 */
export const SERIES = { sales: "#257de0", purchases: "#f47230" } as const;

const toNum = (v: string) => Number(v) || 0;

/** Indian compact axis labels: ₹0, ₹5K, ₹2L, ₹1.5Cr. */
export function compactInr(n: number): string {
  const a = Math.abs(n);
  const f = (x: number, s: string) => `${n < 0 ? "-" : ""}₹${Number.isInteger(x) ? x : x.toFixed(1).replace(/\.0$/, "")}${s}`;
  if (a >= 1e7) return f(a / 1e7, "Cr");
  if (a >= 1e5) return f(a / 1e5, "L");
  if (a >= 1e3) return f(a / 1e3, "K");
  return f(a, "");
}

/** Round axis steps (1, 2, 2.5 or 5 × a power of ten), 4 or 5 of them, with the smallest top that fits the data. */
function niceScale(max: number): { top: number; ticks: number[] } {
  if (max <= 0) return { top: 1000, ticks: [0, 250, 500, 750, 1000] };
  let best = { top: Infinity, n: 4 };
  for (const n of [4, 5]) {
    const raw = max / n, pow = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
    if (step * n < best.top) best = { top: step * n, n };
  }
  return { top: best.top, ticks: Array.from({ length: best.n + 1 }, (_, i) => (best.top / best.n) * i) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (ym: string, long = false) => {
  const [y, m] = ym.split("-").map(Number);
  return long ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1];
};

export interface MonthRow { month: string; sales: string; purchases: string }

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
      <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} /> {label}
    </span>
  );
}

/** Grouped columns: sales and purchases for each month of the year so far, with a tooltip and a table view. */
export function MonthlyChart({ rows }: { rows: MonthRow[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const { top, ticks } = niceScale(Math.max(0, ...rows.flatMap((r) => [toNum(r.sales), toNum(r.purchases)])));
  const h = (v: string) => `${Math.max(0, Math.min(1, toNum(v) / top)) * 100}%`;
  const shown = hover !== null ? rows[hover] : null;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">Sales and purchases by month</h3>
        <div className="flex items-center gap-3"><Swatch color={SERIES.sales} label="Sales" /><Swatch color={SERIES.purchases} label="Purchases" /></div>
      </div>
      <div className="relative" role="img" aria-label={`Column chart of sales and purchases for ${rows.length} months. The same figures are in the table below.`}>
        <div className="flex h-44">
          {/* y-axis labels */}
          <div className="relative w-12 shrink-0 text-right text-[10px] text-muted" aria-hidden>
            {ticks.map((t) => (
              <span key={t} className="num absolute right-2" style={{ bottom: `${(t / top) * 100}%`, transform: "translateY(50%)" }}>{compactInr(t)}</span>
            ))}
          </div>
          <div className="relative flex-1">
            {ticks.map((t) => <div key={t} aria-hidden className="absolute inset-x-0 border-t border-line-soft" style={{ bottom: `${(t / top) * 100}%` }} />)}
            <div className="absolute inset-0 flex">
              {rows.map((r, i) => (
                <div
                  key={r.month} className={`relative flex flex-1 cursor-default items-end justify-center gap-[2px] px-0.5 ${hover === i ? "bg-canvas" : ""}`}
                  onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onClick={() => setHover(hover === i ? null : i)}
                >
                  <div className="w-full max-w-[24px] rounded-t-[4px]" style={{ height: h(r.sales), background: SERIES.sales }} />
                  <div className="w-full max-w-[24px] rounded-t-[4px]" style={{ height: h(r.purchases), background: SERIES.purchases }} />
                </div>
              ))}
            </div>
            {shown && hover !== null && (
              <div
                className="pointer-events-none absolute top-0 z-10 w-44 rounded-md border border-line bg-white p-2.5 text-xs shadow-[var(--shadow-pop)]"
                style={{ left: `${((hover + 0.5) / rows.length) * 100}%`, transform: hover >= rows.length / 2 ? "translateX(calc(-100% - 8px))" : "translateX(8px)" }}
              >
                <p className="mb-1 font-semibold text-ink">{monthName(shown.month, true)}</p>
                <p className="flex items-center justify-between gap-2 text-ink-soft"><Swatch color={SERIES.sales} label="Sales" /><span className="num font-medium text-ink">{fmtMoney(shown.sales)}</span></p>
                <p className="mt-0.5 flex items-center justify-between gap-2 text-ink-soft"><Swatch color={SERIES.purchases} label="Purchases" /><span className="num font-medium text-ink">{fmtMoney(shown.purchases)}</span></p>
              </div>
            )}
          </div>
        </div>
        <div className="ml-12 flex" aria-hidden>
          {rows.map((r) => <span key={r.month} className="flex-1 pt-1 text-center text-[10px] text-muted">{monthName(r.month)}</span>)}
        </div>
      </div>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted hover:text-ink">Show as a table</summary>
        <table className="mt-2 w-full max-w-md text-left">
          <thead><tr className="text-muted"><th className="py-1 font-medium">Month</th><th className="py-1 text-right font-medium">Sales</th><th className="py-1 text-right font-medium">Purchases</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.month} className="border-t border-line-soft">
                <td className="py-1">{monthName(r.month, true)}</td><td className="num py-1 text-right">{fmtMoney(r.sales)}</td><td className="num py-1 text-right">{fmtMoney(r.purchases)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export interface BarRow { key: string; label: string; icon: ReactNode; value: string; note?: ReactNode }

/**
 * Two or three amounts compared as horizontal bars in one hue (the row label and icon say what each is). A negative
 * amount gets no bar and its figure is shown in red with the note that explains it.
 */
export function CompareBars({ rows }: { rows: BarRow[] }) {
  const max = Math.max(0, ...rows.map((r) => toNum(r.value))) || 1;
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const neg = isNegative(r.value);
        return (
          <li key={r.key}>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-2 text-ink-soft">{r.icon}<span className="truncate">{r.label}</span></span>
              <span className={`num shrink-0 font-semibold ${neg ? "text-danger-700" : "text-ink"}`}>{fmtMoney(r.value)}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-canvas" aria-hidden>
              <div className="h-2 rounded-full bg-brand-500" style={{ width: neg ? 0 : `${Math.max(toNum(r.value) > 0 ? 2 : 0, (toNum(r.value) / max) * 100)}%` }} />
            </div>
            {r.note && <p className="mt-1 text-xs text-muted">{r.note}</p>}
          </li>
        );
      })}
    </ul>
  );
}
