"use client";

import { useId } from "react";
import { Checkbox } from "@/components/ui/form";
import { digitsOnly } from "./helpers";
import { BASELINE_FEATURES, BONUS_KEYS, LIMIT_KEYS, limitLabel } from "./entitlements";
import type { Catalogue, EntValues } from "./types";

/**
 * Edits a FULL entitlement map: feature toggles grouped by area + numeric limits (blank = Unlimited) + optional bonus
 * users/storage. Baseline features are shown checked and locked because every licence includes them.
 * The parent decides whether to send the whole map (custom grants) or only the differences (overrides / limit changes).
 */
export function EntitlementEditor({
  catalogue, value, onChange, showBonus = false, original,
}: { catalogue: Catalogue; value: EntValues; onChange: (v: EntValues) => void; showBonus?: boolean; original?: EntValues }) {
  const uid = useId();
  const groups = new Map<string, typeof catalogue.features>();
  for (const f of catalogue.features) groups.set(f.group, [...(groups.get(f.group) ?? []), f]);

  const set = (key: string, v: boolean | number | null) => onChange({ ...value, [key]: v });
  const changed = (key: string) => original !== undefined && original[key] !== value[key] && !(original[key] === undefined && (value[key] === false || value[key] === 0));

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink">Limits</legend>
        <p className="mb-2 text-xs text-muted">Leave a limit blank for Unlimited.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {LIMIT_KEYS.map((k) => {
            const v = value[k];
            const id = `${uid}-${k}`;
            return (
              <div key={k}>
                <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">
                  {limitLabel(k, catalogue)} {changed(k) && <span className="ml-1 text-xs font-normal text-brand-700">changed</span>}
                </label>
                <input
                  id={id} inputMode="numeric" autoComplete="off" placeholder="Unlimited"
                  value={v === null || v === undefined ? "" : String(v)}
                  onChange={(e) => { const d = digitsOnly(e.target.value); set(k, d === "" ? null : Number(d)); }}
                  className="num block h-10 w-full rounded-md border border-line bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                />
              </div>
            );
          })}
        </div>
      </fieldset>

      {showBonus && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink">Bonus on top of the limits</legend>
          <p className="mb-2 text-xs text-muted">Extra users or storage granted by eGhai. Bonuses stay visible separately and survive plan changes.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {BONUS_KEYS.map((k) => {
              const id = `${uid}-${k}`;
              const v = value[k];
              return (
                <div key={k}>
                  <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">
                    {k === "bonus.users" ? "Bonus users" : "Bonus storage (MB)"} {changed(k) && <span className="ml-1 text-xs font-normal text-brand-700">changed</span>}
                  </label>
                  <input
                    id={id} inputMode="numeric" autoComplete="off" placeholder="0" value={typeof v === "number" ? String(v) : ""}
                    onChange={(e) => { const d = digitsOnly(e.target.value); set(k, d === "" ? 0 : Number(d)); }}
                    className="num block h-10 w-full rounded-md border border-line bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                  />
                </div>
              );
            })}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink">Features</legend>
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {Array.from(groups.entries()).map(([group, feats]) => (
            <div key={group}>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{group}</p>
              <div className="space-y-1.5">
                {feats.map((f) => {
                  const baseline = BASELINE_FEATURES.has(f.key);
                  return (
                    <Checkbox
                      key={f.key} label={<>{f.label}{changed(f.key) && <span className="ml-1.5 text-xs text-brand-700">changed</span>}</>}
                      hint={baseline ? "Included in every licence" : undefined}
                      checked={baseline ? true : !!value[f.key]} disabled={baseline}
                      onChange={(e) => set(f.key, e.target.checked)}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
