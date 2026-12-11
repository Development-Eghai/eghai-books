import Link from "next/link";
import { ArrowRight, ChevronRight, LifeBuoy } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import type { HelpGuide } from "./content/help";
import { navTitle } from "./content/help";
import { helpHref } from "./content/help-index";

export function Crumbs({ items }: { items: { href?: string; label: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-muted">
        {items.map((b, i) => (
          <li key={b.label} className="flex items-center gap-1">
            {i > 0 && <ChevronRight size={14} aria-hidden />}
            {b.href ? <Link href={b.href} className="hover:text-brand-700 hover:underline">{b.label}</Link> : <span aria-current="page" className="text-ink-soft">{b.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function GuideCard({ g, section }: { g: HelpGuide; section?: string }) {
  return (
    <Link href={helpHref(g.id)} className="group flex h-full flex-col rounded-lg border border-line bg-white p-4 transition-colors hover:border-brand-300 hover:bg-brand-50/30">
      {section && <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">{section}</span>}
      <span className="flex items-start justify-between gap-2 font-semibold text-ink group-hover:text-brand-800">
        {navTitle(g)}<ArrowRight size={16} className="mt-1 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand-700" aria-hidden />
      </span>
      <span className="mt-1 line-clamp-2 text-sm text-ink-soft">{g.summary}</span>
    </Link>
  );
}

export function StillStuck() {
  return (
    <div className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-canvas/60 p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-800"><LifeBuoy size={20} aria-hidden /></span>
        <div>
          <h2 className="font-semibold text-ink">Still stuck?</h2>
          <p className="mt-0.5 max-w-xl text-sm text-ink-soft">Send us what you were trying to do and what you saw. Please do not include your password.</p>
        </div>
      </div>
      <ButtonLink href="/contact?topic=support">Contact us</ButtonLink>
    </div>
  );
}
