import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ExternalLink, Info, Lightbulb } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Crumbs, GuideCard, StillStuck } from "@/components/marketing/help-parts";
import { pageMetadata } from "@/components/marketing/seo";
import { categoryById, guideById, HELP_GUIDES, navTitle } from "@/components/marketing/content/help";
import { helpHref, READING_ORDER, topicHref, topicShort } from "@/components/marketing/content/help-index";

export const dynamicParams = false;

export function generateStaticParams() {
  return HELP_GUIDES.map((g) => ({ slug: g.id }));
}

export async function generateMetadata(props: PageProps<"/help/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const g = guideById(slug);
  if (!g) return { title: "Guide not found", robots: { index: false } };
  return pageMetadata({ title: `${navTitle(g)}: eGhai Books help`, description: g.summary, path: helpHref(g.id) });
}

export default async function GuidePage(props: PageProps<"/help/[slug]">) {
  const { slug } = await props.params;
  const g = guideById(slug);
  if (!g) notFound();
  const cat = categoryById(g.category)!;
  const i = READING_ORDER.findIndex((x) => x.id === g.id);
  const prev = READING_ORDER[i - 1];
  const next = READING_ORDER[i + 1];
  const related = READING_ORDER.filter((x) => x.id !== g.id && x.category === g.category && (!g.group || x.group === g.group)).slice(0, 4);

  return (
    <article className="max-w-3xl">
      <Crumbs items={[{ href: "/help", label: "Help centre" }, { href: topicHref(cat.id), label: topicShort(cat.id) }, ...(g.group ? [{ label: g.group }] : [])]} />
      <h1 className="text-3xl font-semibold tracking-tight text-ink">{navTitle(g)}</h1>
      <p className="mt-3 text-lg leading-relaxed text-ink-soft">{g.summary}</p>
      {g.href && (
        <div className="mt-5">
          <ButtonLink href={g.href} variant="secondary" size="sm"><ExternalLink size={15} aria-hidden /> Open {navTitle(g)} in eGhai Books</ButtonLink>
          <span className="ml-3 text-xs text-muted">You will be asked to sign in first.</span>
        </div>
      )}

      {g.why && (
        <div className="mt-8 flex gap-3 rounded-lg border border-brand-200 bg-brand-50/60 p-4">
          <Lightbulb size={20} className="mt-0.5 shrink-0 text-brand-700" aria-hidden />
          <div><p className="font-semibold text-ink">Why it&apos;s there</p><p className="mt-0.5 text-[15px] leading-relaxed text-ink-soft">{g.why}</p></div>
        </div>
      )}

      {g.steps && g.steps.length > 0 && (
        <section className="mt-8" aria-labelledby="steps">
          <h2 id="steps" className="text-xl font-semibold text-ink">{g.steps.length > 1 ? "Step by step" : "How to use it"}</h2>
          <ol className="mt-4 space-y-4">
            {g.steps.map((s, n) => (
              <li key={n} className="flex gap-4">
                <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-semibold text-white">{n + 1}</span>
                <p className="pt-0.5 text-[15px] leading-relaxed text-ink-soft">{s}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      {g.notes?.map((n, k) => (
        <div key={k} className="mt-6 flex gap-3 rounded-lg border border-line bg-canvas/70 p-4">
          <Info size={20} className="mt-0.5 shrink-0 text-info-600" aria-hidden />
          <div><p className="font-semibold text-ink">Good to know</p><p className="mt-0.5 text-[15px] leading-relaxed text-ink-soft">{n}</p></div>
        </div>
      ))}

      {g.terms && g.terms.length > 0 && (
        <section className="mt-8" aria-labelledby="terms">
          <h2 id="terms" className="text-xl font-semibold text-ink">Words on this screen</h2>
          <dl className="mt-3 divide-y divide-line-soft rounded-lg border border-line">
            {g.terms.map(([t, d]) => (
              <div key={t} className="grid gap-1 px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4">
                <dt className="font-medium text-ink">{t}</dt><dd className="text-[15px] text-ink-soft">{d}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <nav aria-label="Previous and next guide" className="mt-12 grid gap-3 border-t border-line pt-6 sm:grid-cols-2">
        {prev ? (
          <Link href={helpHref(prev.id)} className="group rounded-lg border border-line p-4 hover:border-brand-300">
            <span className="flex items-center gap-1 text-xs text-muted"><ArrowLeft size={13} aria-hidden /> Previous</span>
            <span className="mt-0.5 block font-medium text-ink group-hover:text-brand-800">{navTitle(prev)}</span>
          </Link>
        ) : <span />}
        {next && (
          <Link href={helpHref(next.id)} className="group rounded-lg border border-line p-4 text-right hover:border-brand-300">
            <span className="flex items-center justify-end gap-1 text-xs text-muted">Next <ArrowRight size={13} aria-hidden /></span>
            <span className="mt-0.5 block font-medium text-ink group-hover:text-brand-800">{navTitle(next)}</span>
          </Link>
        )}
      </nav>

      {related.length > 0 && (
        <section className="mt-10" aria-labelledby="related">
          <h2 id="related" className="text-lg font-semibold text-ink">Related guides</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">{related.map((r) => <li key={r.id}><GuideCard g={r} /></li>)}</ul>
        </section>
      )}
      <StillStuck />
    </article>
  );
}
