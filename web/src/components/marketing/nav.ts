import { INDUSTRIES } from "./content/industries";

export interface NavLink { href: string; label: string }

export const NAV_LINKS: NavLink[] = [
  { href: "/features", label: "Features" },
  { href: "/industries", label: "Industries" },
  { href: "/pricing", label: "Pricing" },
  { href: "/demo", label: "Demo" },
  { href: "/help", label: "Help" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

export const FOOTER_GROUPS: { title: string; links: NavLink[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/features", label: "Features" },
      { href: "/pricing", label: "Pricing" },
      { href: "/demo", label: "Product demonstrations" },
      { href: "/faq", label: "FAQ" },
      { href: "/help", label: "Help centre" },
      { href: "/developers", label: "Developers (API)" },
    ],
  },
  {
    title: "Solutions",
    links: INDUSTRIES.map((i) => ({ href: `/industries/${i.slug}`, label: i.name })),
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About eGhai Books" },
      { href: "/contact", label: "Contact us" },
      { href: "/login", label: "Login" },
      { href: "/register", label: "Start Free Trial" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
      { href: "/refund-policy", label: "Refund & Cancellation" },
      { href: "/data-protection", label: "Data Protection" },
    ],
  },
];
