import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Crumbs, GuideCard, StillStuck } from "@/components/marketing/help-parts";
import { pageMetadata } from "@/components/marketing/seo";
import { categoryById, HELP_CATEGORIES } from "@/components/marketing/content/help";
import { groupsOf, guidesIn, topicHref } from "@/components/marketing/content/help-index";

export const dynamicParams = false;

export function generateStaticParams() {
  return HELP_CATEGORIES.map((c) => ({ category: c.id }));
}

export async function generateMetadata(props: PageProps<"/help/topic/[category]">): Promise<Metadata> {
  const { category } = await props.params;
  const c = categoryById(category);
  if (!c) return { title: "Topic not found", robots: { index: false } };
  return pageMetadata({ title: `${c.title}: help centre`, description: c.description, path: topicHref(c.id) });
}

export default async function TopicPage(props: PageProps<"/help/topic/[category]">) {
  const { category } = await props.params;
  const c = categoryById(category);
  if (!c) notFound();
  const parts = groupsOf(guidesIn(c.id));
  return (
    <div>
      <Crumbs items={[{ href: "/help", label: "Help centre" }, { label: c.title }]} />
      <h1 className="text-3xl font-semibold tracking-tight text-ink">{c.title}</h1>
      <p className="mt-2 max-w-2xl text-ink-soft">{c.description}</p>
      {parts.map((p) => (
        <section key={p.title ?? "all"} className="mt-8" aria-labelledby={p.title ? `g-${p.title}` : undefined}>
          {p.title && <h2 id={`g-${p.title}`} className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">{p.title}</h2>}
          <ul className="grid gap-3 sm:grid-cols-2">
            {p.guides.map((g) => <li key={g.id}><GuideCard g={g} /></li>)}
          </ul>
        </section>
      ))}
      <StillStuck />
    </div>
  );
}
