import type { ReactNode } from "react";
import Link from "next/link";
import { Container } from "@/components/marketing/section";
import { DocsNav, DocsSearch } from "@/components/marketing/docs";
import { guideById, navTitle, POPULAR_GUIDES } from "@/components/marketing/content/help";
import { helpHref, helpNav, helpSearch } from "@/components/marketing/content/help-index";

/** Help centre frame: search across every guide on top, topics on the left, the guide on the right. */
export default function HelpLayout({ children }: { children: ReactNode }) {
  const nav = helpNav();
  const popular = POPULAR_GUIDES.map(guideById).filter((g) => g !== undefined);
  return (
    <>
      <section className="border-b border-line bg-gradient-to-b from-brand-50 to-brand-50/30">
        <Container className="py-8 sm:py-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">eGhai Books help centre</p>
          <p className="mt-1 text-xl font-semibold text-ink sm:text-2xl">Search every guide, or pick a topic</p>
          <div className="mt-5 max-w-2xl">
            <DocsSearch
              entries={helpSearch()} label="Search the help centre" placeholder="Search: invoice, GSTIN, GST returns, invite…"
              empty={<Link href="/contact?topic=support" className="font-medium text-brand-700 underline">Ask us instead</Link>}
            />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Popular:</span>
            {popular.map((g) => (
              <Link key={g.id} href={helpHref(g.id)} className="rounded-full border border-line bg-white px-3 py-1 text-ink-soft hover:border-brand-300 hover:text-brand-700">{navTitle(g)}</Link>
            ))}
          </div>
        </Container>
      </section>
      <Container className="py-8 sm:py-10">
        <div className="grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-10">
          <aside className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pb-6 pr-2 [scrollbar-width:thin]">
              <DocsNav groups={nav} mode="route" label="Help topics" />
            </div>
          </aside>
          <div className="min-w-0">
            <div className="mb-6 lg:hidden"><DocsNav groups={nav} mode="route" variant="mobile" label="Help topics" /></div>
            {children}
          </div>
        </div>
      </Container>
    </>
  );
}
