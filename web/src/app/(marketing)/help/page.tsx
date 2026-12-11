import Link from "next/link";
import { ArrowRight, BookOpen, Building2, Code2, CreditCard, Database, MessageCircleQuestion, Rocket, Users, Wrench, type LucideIcon } from "lucide-react";
import { GuideCard, StillStuck } from "@/components/marketing/help-parts";
import { pageMetadata } from "@/components/marketing/seo";
import { guideById, HELP_CATEGORIES, HELP_GUIDES, POPULAR_GUIDES } from "@/components/marketing/content/help";
import { guidesIn, topicHref, topicShort } from "@/components/marketing/content/help-index";

export const metadata = pageMetadata({
  title: "Help centre",
  description:
    "Guides for eGhai Books: getting started, business and GST setup, every screen explained (invoices, bills, stock, accounts, GST returns, reports), users and roles, plans, and troubleshooting.",
  path: "/help",
});

const ICONS: Record<string, LucideIcon> = {
  "getting-started": Rocket, "business-gst": Building2, "using-books": BookOpen, "users-roles": Users,
  subscription: CreditCard, "your-data": Database, troubleshooting: Wrench,
};

export default function HelpHome() {
  const popular = POPULAR_GUIDES.map(guideById).filter((g) => g !== undefined);
  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight text-ink">How can we help?</h1>
      <p className="mt-2 max-w-2xl text-ink-soft">
        {HELP_GUIDES.length} short, step-by-step guides. Search above, or start with a topic.
      </p>

      <h2 className="mt-10 text-lg font-semibold text-ink">Browse by topic</h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {HELP_CATEGORIES.map((c) => {
          const Icon = ICONS[c.id] ?? BookOpen;
          const n = guidesIn(c.id).length;
          return (
            <li key={c.id}>
              <Link href={topicHref(c.id)} className="group flex h-full flex-col rounded-xl border border-line bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-sm">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700 group-hover:bg-brand-100"><Icon size={20} aria-hidden /></span>
                <span className="mt-3 font-semibold text-ink group-hover:text-brand-800">{topicShort(c.id)}</span>
                <span className="mt-1 flex-1 text-sm text-ink-soft">{c.description}</span>
                <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-brand-700">{n} {n === 1 ? "guide" : "guides"}<ArrowRight size={14} aria-hidden /></span>
              </Link>
            </li>
          );
        })}
      </ul>

      <h2 className="mt-12 text-lg font-semibold text-ink">Popular guides</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {popular.map((g) => <li key={g.id}><GuideCard g={g} section={topicShort(g.category)} /></li>)}
      </ul>

      <h2 className="mt-12 text-lg font-semibold text-ink">More ways to find answers</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {[
          { href: "/faq", icon: MessageCircleQuestion, title: "Frequently asked questions", text: "Quick answers about plans, GST, data and security." },
          { href: "/developers", icon: Code2, title: "Developers (API)", text: "Connect your shop, POS or other software to your books." },
        ].map((x) => (
          <li key={x.href}>
            <Link href={x.href} className="group flex items-start gap-3 rounded-lg border border-line bg-white p-4 hover:border-brand-300">
              <x.icon size={20} className="mt-0.5 shrink-0 text-brand-700" aria-hidden />
              <span><span className="block font-semibold text-ink group-hover:text-brand-800">{x.title}</span><span className="block text-sm text-ink-soft">{x.text}</span></span>
            </Link>
          </li>
        ))}
      </ul>
      <StillStuck />
    </div>
  );
}
