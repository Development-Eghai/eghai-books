import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Industry } from "./content/industries";

export function IndustryCard({ industry }: { industry: Industry }) {
  const Icon = industry.icon;
  return (
    <Link
      href={`/industries/${industry.slug}`}
      className="group flex h-full flex-col rounded-[var(--radius-card)] border border-line bg-white p-5 shadow-[var(--shadow-card)] transition-colors hover:border-brand-300 hover:bg-brand-50/40"
    >
      <span className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <h3 className="text-base font-semibold text-ink">{industry.name}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{industry.summary}</p>
      <span className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-medium text-brand-700">
        See how it fits
        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
