import type { MetadataRoute } from "next";
import { HELP_CATEGORIES, HELP_GUIDES } from "@/components/marketing/content/help";
import { INDUSTRIES } from "@/components/marketing/content/industries";
import { SITE_URL } from "@/components/marketing/seo";

const PAGES: { path: string; priority: number; changeFrequency: "weekly" | "monthly" | "yearly" }[] = [
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/features", priority: 0.9, changeFrequency: "weekly" },
  { path: "/pricing", priority: 0.9, changeFrequency: "weekly" },
  { path: "/industries", priority: 0.8, changeFrequency: "monthly" },
  { path: "/demo", priority: 0.7, changeFrequency: "monthly" },
  { path: "/about", priority: 0.6, changeFrequency: "monthly" },
  { path: "/contact", priority: 0.6, changeFrequency: "yearly" },
  { path: "/faq", priority: 0.7, changeFrequency: "monthly" },
  { path: "/help", priority: 0.6, changeFrequency: "monthly" },
  { path: "/developers", priority: 0.5, changeFrequency: "monthly" },
  { path: "/privacy", priority: 0.3, changeFrequency: "yearly" },
  { path: "/terms", priority: 0.3, changeFrequency: "yearly" },
  { path: "/refund-policy", priority: 0.3, changeFrequency: "yearly" },
  { path: "/data-protection", priority: 0.3, changeFrequency: "yearly" },
  { path: "/login", priority: 0.4, changeFrequency: "yearly" },
  { path: "/register", priority: 0.8, changeFrequency: "yearly" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const industries = INDUSTRIES.map((i) => ({
    path: `/industries/${i.slug}`,
    priority: 0.7,
    changeFrequency: "monthly" as const,
  }));
  const help = [
    ...HELP_CATEGORIES.map((c) => ({ path: `/help/topic/${c.id}`, priority: 0.5, changeFrequency: "monthly" as const })),
    ...HELP_GUIDES.map((g) => ({ path: `/help/${g.id}`, priority: 0.4, changeFrequency: "monthly" as const })),
  ];
  return [...PAGES, ...industries, ...help].map((p) => ({
    url: `${SITE_URL.replace(/\/$/, "")}${p.path === "/" ? "" : p.path}`,
    changeFrequency: p.changeFrequency,
    priority: p.priority,
  }));
}
