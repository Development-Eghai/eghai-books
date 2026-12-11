import { Check, Minus } from "lucide-react";
import { Card } from "@/components/ui/layout";
import { DOES, DOES_NOT } from "./content/features";

/** Plain two-column statement of what eGhai Books does and what it does not do. Used on the home page. */
export function ScopeOverview() {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <h3 className="text-base font-semibold text-ink">What eGhai Books does</h3>
        <ul className="mt-4 space-y-2.5">
          {DOES.map((t) => (
            <li key={t} className="flex items-start gap-2.5 text-sm text-ink-soft">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <h3 className="text-base font-semibold text-ink">What eGhai Books does not do</h3>
        <ul className="mt-4 space-y-2.5">
          {DOES_NOT.map((t) => (
            <li key={t} className="flex items-start gap-2.5 text-sm text-ink-soft">
              <Minus className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
