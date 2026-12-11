import type { DocGroup, SearchEntry } from "../docs";
import { HELP_CATEGORIES, HELP_GUIDES, navTitle, type HelpGuide } from "./help";

export const helpHref = (id: string) => `/help/${id}`;
export const topicHref = (id: string) => `/help/topic/${id}`;
/** Short names for the menu; the topic page shows the full title. */
export const topicShort = (id: string) => (id === "using-books" ? "Every screen explained" : HELP_CATEGORIES.find((c) => c.id === id)?.title ?? id);

export const guidesIn = (category: string) => HELP_GUIDES.filter((g) => g.category === category);

/** Screen guides grouped by their app menu group, in menu order; other topics come back as one unnamed group. */
export function groupsOf(guides: HelpGuide[]): { title: string | null; guides: HelpGuide[] }[] {
  if (!guides.some((g) => g.group)) return [{ title: null, guides }];
  return [...new Set(guides.map((g) => g.group!))].map((t) => ({ title: t, guides: guides.filter((g) => g.group === t) }));
}

export function helpNav(): DocGroup[] {
  return HELP_CATEGORIES.map((c) => {
    const parts = groupsOf(guidesIn(c.id));
    const link = (g: HelpGuide) => ({ title: navTitle(g), href: helpHref(g.id) });
    return parts[0].title === null
      ? { id: c.id, title: topicShort(c.id), href: topicHref(c.id), links: parts[0].guides.map(link) }
      : { id: c.id, title: topicShort(c.id), href: topicHref(c.id), links: [], sub: parts.map((p) => ({ title: p.title!, links: p.guides.map(link) })) };
  });
}

export function helpSearch(): SearchEntry[] {
  return HELP_GUIDES.map((g) => ({
    title: navTitle(g),
    href: helpHref(g.id),
    section: g.group ? `${topicShort(g.category)} › ${g.group}` : topicShort(g.category),
    text: [g.summary, g.why, ...(g.steps ?? []), ...(g.notes ?? []), ...(g.terms ?? []).map(([t, d]) => `${t}: ${d}`)].filter(Boolean).join(" "),
  }));
}

/** The order a reader would go through the guides: the menu order. Used for previous / next links. */
export const READING_ORDER = HELP_CATEGORIES.flatMap((c) => groupsOf(guidesIn(c.id)).flatMap((p) => p.guides));
