import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type { FaqItem } from "./content/faq";

/** Accessible accordion built on native <details>/<summary>: keyboard operable and works without JavaScript. */
export function Faq({ items, headingLevel: H = "h3" }: { items: FaqItem[]; headingLevel?: "h2" | "h3" }) {
  return (
    <div className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-white">
      {items.map((item) => (
        <details key={item.id} id={item.id} className="group scroll-mt-24 px-4 sm:px-5">
          <summary className="flex cursor-pointer list-none items-start justify-between gap-4 py-4 text-left [&::-webkit-details-marker]:hidden">
            <H className="text-base font-semibold text-ink">{item.q}</H>
            <ChevronDown className="mt-0.5 h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="space-y-3 pb-5 pr-8 text-sm leading-relaxed text-ink-soft sm:text-base">
            {item.a.map((p, i) => <p key={i}>{p}</p>)}
            {item.link && (
              <p>
                <Link href={item.link.href} className="font-medium text-brand-700 underline-offset-4 hover:underline">{item.link.label}</Link>
              </p>
            )}
          </div>
        </details>
      ))}
    </div>
  );
}
