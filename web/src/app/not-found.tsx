import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { Container } from "@/components/marketing/section";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The page you were looking for could not be found.",
};

const HELPFUL = [
  { href: "/features", label: "Features", text: "What eGhai Books does." },
  { href: "/pricing", label: "Pricing", text: "Current plans, limits and the free trial." },
  { href: "/industries", label: "Industries", text: "How it fits retail, wholesale, service firms and more." },
  { href: "/help", label: "Help centre", text: "Guides for registration, setup and users." },
  { href: "/faq", label: "FAQ", text: "Plain answers to common questions." },
  { href: "/contact", label: "Contact us", text: "Send the team a message." },
];

export default function NotFound() {
  return (
    <MarketingShell>
      <section className="py-16 sm:py-24" aria-labelledby="nf-heading">
        <Container>
          <div className="max-w-2xl">
            <p className="num text-sm font-semibold text-brand-700">Error 404</p>
            <h1 id="nf-heading" className="mt-2 text-3xl font-semibold text-ink sm:text-4xl">We could not find that page</h1>
            <p className="mt-4 text-base leading-relaxed text-ink-soft sm:text-lg">
              The address may be mistyped, or the page may have moved. Here are some places to go instead.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink href="/" size="lg">Go to the home page</ButtonLink>
              <ButtonLink href="/login" size="lg" variant="secondary">Login</ButtonLink>
            </div>
          </div>
          <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {HELPFUL.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="block h-full rounded-[var(--radius-card)] border border-line bg-white p-4 transition-colors hover:border-brand-300 hover:bg-brand-50/40">
                  <span className="text-base font-semibold text-ink">{l.label}</span>
                  <span className="mt-1 block text-sm text-ink-soft">{l.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </section>
    </MarketingShell>
  );
}
