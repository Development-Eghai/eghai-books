import clsx from "clsx";
import Link from "next/link";
import type { CSSProperties } from "react";
import {
  ArrowRight, BadgeCheck, BookOpen, Building, Check, Cloud, FileJson, Receipt, Scale, ShieldCheck, Users, type LucideIcon,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { CtaBand } from "@/components/marketing/cta-band";
import { Faq } from "@/components/marketing/faq";
import { faqById } from "@/components/marketing/content/faq";
import { FeatureCard } from "@/components/marketing/feature-card";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { INDUSTRIES } from "@/components/marketing/content/industries";
import { IndustryCard } from "@/components/marketing/industry-card";
import { JsonLd } from "@/components/marketing/json-ld";
import { HOME_STATE, sampleGstin } from "@/components/marketing/landing/gst-demo";
import { InvoicePlayground } from "@/components/marketing/landing/invoice-playground";
import { FeatureShowcase } from "@/components/marketing/landing/feature-showcase";
import { Reveal } from "@/components/marketing/landing/reveal";
import { MockupFrame } from "@/components/marketing/mockup-frame";
import { DashboardMockup } from "@/components/marketing/mockups";
import { PricingTeaser } from "@/components/marketing/pricing-teaser";
import { ScopeOverview } from "@/components/marketing/scope-overview";
import { Container, Section, SectionHeading } from "@/components/marketing/section";
import { SITE_NAME, SITE_URL, TAGLINE, pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: `${SITE_NAME} — ${TAGLINE}`,
  description:
    "Cloud accounting, GST and billing software for Indian businesses, from eGhai | ஈகை. Keep your books, raise GST invoices, record purchases and start a free trial.",
  path: "/",
  absoluteTitle: true,
});

interface CardSpec { icon: LucideIcon; title: string; description: string }

const BENEFITS: CardSpec[] = [
  {
    icon: Building,
    title: "Built for Indian businesses",
    description: "Rupee amounts in Indian digit grouping, an April to March financial year by default, and PAN and GST registration captured the way Indian businesses hold them.",
  },
  {
    icon: BookOpen,
    title: "Accounting, billing and GST in one set of books",
    description: "Invoices, purchase bills, receipts and payments post to the same double-entry books, and your reports and GST summary come from them.",
  },
  {
    icon: Receipt,
    title: "Guided setup",
    description: "A step-by-step setup asks for your business details and GST registration, then creates your workspace for you.",
  },
  {
    icon: Users,
    title: "The right access for each person",
    description: "Invite your team and your accountant with roles for accounts, sales, purchase and audit, or build custom roles.",
  },
  {
    icon: ShieldCheck,
    title: "Your data stays your own",
    description: "Each business's data is kept strictly separate from every other business, important actions are written to a tamper-evident audit trail, and you can export all your books as CSV files any time.",
  },
  {
    icon: Cloud,
    title: "Work from anywhere",
    description: "Open eGhai Books in a browser on a desktop, tablet or phone. There is nothing to install.",
  },
];

/** What is in the product today; every name here is a working screen. */
const MODULES = [
  "GST tax invoices", "Bills of supply", "Quotations", "Credit notes", "Receipts", "Purchase bills", "Debit notes",
  "Supplier payments", "Stock and barcode scanning", "Chart of accounts", "Journal vouchers", "Bank reconciliation",
  "Trial balance", "Profit & loss", "Balance sheet", "GSTR-1 file", "GSTR-3B figures", "HSN summary",
  "Roles and permissions", "Two-factor sign-in", "Audit trail", "CSV export", "Public API",
];

const HERO_FACTS = ["Exact to the paisa", "GSTIN check digit verified", "Export all your books any time"];

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: SITE_NAME,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web browser",
  url: SITE_URL,
  description: "Cloud accounting, GST and billing software for Indian businesses.",
  publisher: { "@type": "Organization", name: "eGhai | ஈகை" },
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

export default function HomePage() {
  return (
    <>
      <JsonLd data={jsonLd} />

      {/* Hero */}
      <section className="relative isolate overflow-hidden bg-linear-to-b from-brand-50 via-white to-white">
        <div aria-hidden="true" className="ledger-rules-light absolute inset-0 -z-10" />
        <div aria-hidden="true" className="absolute -right-48 -top-56 -z-10 h-160 w-160 rounded-full bg-brand-200/45 blur-3xl" />
        <div aria-hidden="true" className="absolute -bottom-64 -left-40 -z-10 h-120 w-120 rounded-full bg-gold-200/50 blur-3xl" />
        <Container className="grid items-center gap-14 py-14 sm:py-20 lg:grid-cols-[1.05fr_1fr] lg:py-24">
          <div>
            <p className="eg-rise inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/80 px-3 py-1 text-xs font-medium text-brand-800 shadow-sm" style={d(0)}>
              <span className="eg-pulse h-1.5 w-1.5 rounded-full bg-gold-400" aria-hidden="true" />
              Accounting, GST and billing for Indian businesses
            </p>
            <h1 className="eg-rise mt-5 text-[2.35rem] font-semibold leading-[1.08] tracking-tight text-ink sm:text-5xl" style={d(120)}>
              Complete Business Accounting.{" "}<br className="hidden sm:inline" />
              <span className="eg-underline text-brand-600">One Simple Platform.</span>
            </h1>
            <p className="eg-rise mt-6 max-w-xl text-base leading-relaxed text-ink-soft sm:text-lg" style={d(240)}>
              eGhai Books is cloud accounting, GST and billing software for Indian businesses. Keep your books, raise GST invoices, record purchases and see your reports. Register, set up your business and GST details with a guided setup, and start a free trial.
            </p>
            <div className="eg-rise mt-8 flex flex-wrap items-center gap-3" style={d(360)}>
              <ButtonLink href="/register" size="lg" className="shadow-lg shadow-brand-600/25">Start Free Trial</ButtonLink>
              <ButtonLink href="/features" size="lg" variant="secondary">Explore Features</ButtonLink>
              <Link href="/login" className="px-2 py-2 text-sm font-medium text-brand-700 underline-offset-4 hover:underline">Login</Link>
            </div>
            <ul className="eg-rise mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-soft" style={d(480)}>
              {HERO_FACTS.map((f) => (
                <li key={f} className="flex items-center gap-1.5"><Check className="h-4 w-4 text-brand-600" aria-hidden="true" />{f}</li>
              ))}
            </ul>
            <p className="eg-rise mt-4 max-w-xl text-xs text-muted" style={d(560)}>
              The free trial starts when you finish setup. No payment is taken on this website.
            </p>
          </div>

          <div className="eg-rise relative lg:perspective-[1800px]" style={d(300)}>
            <div className="transition-transform duration-700 ease-out lg:transform-[rotateY(-9deg)_rotateX(3deg)] lg:hover:transform-none">
              <MockupFrame
                title="eGhai Books — Dashboard"
                label="Illustration of the eGhai Books dashboard with a company switcher, summary tiles, a chart and a getting-started checklist. All values are placeholders."
              >
                <DashboardMockup />
              </MockupFrame>
            </div>
            <Chip className="-left-6 -top-5" delay={0} icon={BadgeCheck} title="GSTIN check digit valid" sub={sampleGstin(HOME_STATE.code)} mono />
            <Chip className="-right-5 top-[38%]" delay={1500} icon={Scale} title="Debits = Credits" sub="Trial balance agrees" />
            <Chip className="-left-8 bottom-14" delay={3000} icon={FileJson} title="GSTR-1 file prepared" sub="JSON for the GST portal" />
          </div>
        </Container>
      </section>

      {/* What is inside: a slow ticker */}
      <div className="eg-marquee-wrap relative overflow-hidden border-y border-line bg-white py-3.5 text-sm font-medium text-ink-soft">
        <p className="sr-only">In eGhai Books today: {MODULES.join(", ")}.</p>
        <div aria-hidden="true" className="eg-marquee flex w-max">
          {[...MODULES, ...MODULES].map((m, i) => (
            <span key={i} className="flex items-center gap-6 whitespace-nowrap pr-6">
              {m}<span className="h-1.5 w-1.5 rounded-full bg-gold-400" />
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-20 bg-linear-to-r from-white to-transparent" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-20 bg-linear-to-l from-white to-transparent" />
      </div>

      {/* Features: a tabbed showcase */}
      <Section labelledBy="features-heading">
        <Reveal>
          <SectionHeading id="features-heading" eyebrow="Features" title="Everything the business needs, in one workspace" description="Accounting, GST billing, purchase, stock, reports, team access and your data, each of them in the product today. Pick an area to see what it does." />
        </Reveal>
        <Reveal delay={120} className="mt-10"><FeatureShowcase /></Reveal>
        <div className="mt-8">
          <ButtonLink href="/features" variant="secondary" icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />} className="flex-row-reverse">See every feature</ButtonLink>
        </div>
      </Section>

      {/* Try it: one invoice, every book it touches */}
      <section aria-labelledby="try-heading" className="relative overflow-hidden bg-canvas py-16 sm:py-24">
        <div aria-hidden="true" className="ledger-rules-light absolute inset-0" />
        <Container className="relative">
          <Reveal>
            <SectionHeading
              id="try-heading" eyebrow="Try it here"
              title={<>One invoice. <span className="text-brand-600">Every book it touches.</span></>}
              description="Change the quantity, the price, the GST rate or where the customer is. The journal entry and the GST return figures follow as you type: GST is rounded on each line, then the total to the nearest rupee."
            />
          </Reveal>
          <Reveal delay={120} className="mt-10"><InvoicePlayground /></Reveal>
          <p className="mt-6 text-xs text-muted">
            A working sample that runs in your browser. Nothing you type here is sent or saved, and the GSTINs use placeholder PANs.
          </p>
        </Container>
      </section>

      {/* Benefits, as a bento */}
      <Section labelledBy="benefits-heading">
        <Reveal>
          <SectionHeading id="benefits-heading" eyebrow="Why eGhai Books" title="Your business finances, simplified" description="Clear, dependable accounting software that explains itself, built around how Indian businesses actually work." />
        </Reveal>
        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <Reveal className="md:col-span-2"><IndiaCard spec={BENEFITS[0]} /></Reveal>
          {BENEFITS.slice(1, 4).map((b, i) => (
            <Reveal key={b.title} delay={(i + 1) * 80} className="h-full"><FeatureCard icon={b.icon} title={b.title} description={b.description} /></Reveal>
          ))}
          <Reveal delay={240} className="h-full"><FeatureCard icon={BENEFITS[5].icon} title={BENEFITS[5].title} description={BENEFITS[5].description} /></Reveal>
          <Reveal delay={80} className="md:col-span-2 lg:col-span-3"><DataCard spec={BENEFITS[4]} /></Reveal>
        </div>
      </Section>

      {/* Pricing, live from the API */}
      <section aria-labelledby="pricing-heading" className="relative isolate overflow-hidden bg-linear-to-b from-white via-brand-50/70 to-white py-16 sm:py-24">
        <div aria-hidden="true" className="absolute left-1/2 top-40 -z-10 h-120 w-240 -translate-x-1/2 rounded-full bg-brand-200/35 blur-3xl" />
        <div aria-hidden="true" className="absolute -right-32 bottom-0 -z-10 h-96 w-96 rounded-full bg-gold-200/40 blur-3xl" />
        <Container>
          <Reveal>
            <SectionHeading id="pricing-heading" align="center" eyebrow="Pricing" title="Simple plans, shown as they are" description="Start free, then pick the plan that fits. Prices, limits and features are loaded live from our system." />
          </Reveal>
          <div className="mt-10"><PricingTeaser /></div>
        </Container>
      </section>

      {/* Industries */}
      <Section tone="canvas" labelledBy="industries-heading">
        <Reveal>
          <SectionHeading id="industries-heading" eyebrow="Industries" title="Made for the way you trade" description="From shop counters to service firms, see how eGhai Books fits your kind of business." />
        </Reveal>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {INDUSTRIES.map((ind, i) => (
            <Reveal key={ind.slug} delay={(i % 4) * 80} className="h-full"><IndustryCard industry={ind} /></Reveal>
          ))}
        </div>
      </Section>

      {/* How it works */}
      <Section labelledBy="how-heading">
        <Reveal>
          <SectionHeading id="how-heading" eyebrow="How it works" title="From sign-up to a working workspace" description="Five steps from registration to a workspace ready for your books." />
          <div className="mt-10"><HowItWorks /></div>
        </Reveal>
      </Section>

      {/* Scope */}
      <Section tone="canvas" labelledBy="scope-heading">
        <Reveal>
          <SectionHeading id="scope-heading" eyebrow="What it is" title="A focused accounting and GST-billing product" description="We would rather tell you plainly than overpromise. This is what eGhai Books does, and what it does not." />
          <div className="mt-10"><ScopeOverview /></div>
        </Reveal>
      </Section>

      {/* FAQ teaser */}
      <Section labelledBy="faq-heading">
        <Reveal>
          <SectionHeading id="faq-heading" eyebrow="FAQ" title="Questions we hear most" />
        </Reveal>
        <div className="mt-8 max-w-3xl">
          <Faq items={faqById(["what-is-eghai-books", "what-it-does", "what-it-does-not", "gst-filing", "free-trial"])} />
          <p className="mt-5">
            <Link href="/faq" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 underline-offset-4 hover:underline">
              Read all questions <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </p>
        </div>
      </Section>

      <CtaBand secondary={{ href: "/features", label: "Explore Features" }} />
    </>
  );
}

/** A small floating card beside the hero illustration. Decorative: the same facts are in the page text. */
function Chip({ className, delay, icon: Icon, title, sub, mono }: {
  className: string; delay: number; icon: LucideIcon; title: string; sub: string; mono?: boolean;
}) {
  return (
    <div aria-hidden="true" className={clsx("absolute hidden sm:block", className)}>
      <div className="eg-float flex items-center gap-2.5 rounded-xl border border-line bg-white/95 px-3 py-2 text-ink shadow-xl shadow-brand-900/10 backdrop-blur" style={d(delay)}>
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Icon className="h-4 w-4" /></span>
        <span>
          <span className="block text-xs font-semibold">{title}</span>
          <span className={clsx("block text-[11px] text-muted", mono && "font-mono")}>{sub}</span>
        </span>
      </div>
    </div>
  );
}

function IndiaCard({ spec }: { spec: CardSpec }) {
  const Icon = spec.icon;
  return (
    <div className="group relative isolate flex h-full flex-col overflow-hidden rounded-2xl border border-brand-100 bg-linear-to-br from-brand-50 via-white to-gold-200/40 p-6 transition duration-300 hover:-translate-y-1 hover:shadow-(--shadow-pop) sm:flex-row sm:items-center sm:gap-8 sm:p-8">
      <div aria-hidden="true" className="ledger-rules-light absolute inset-0 -z-10" />
      <div aria-hidden="true" className="absolute -right-24 -top-24 -z-10 h-72 w-72 rounded-full bg-brand-200/50 blur-3xl transition-transform duration-700 group-hover:scale-125" />
      <div className="sm:flex-1">
        <span className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-600 text-white"><Icon className="h-5 w-5" aria-hidden="true" /></span>
        <h3 className="text-lg font-semibold text-ink">{spec.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{spec.description}</p>
      </div>
      <div aria-hidden="true" className="mt-6 shrink-0 sm:mt-0 sm:text-right">
        <p className="font-display text-3xl font-semibold tabular-nums tracking-tight text-brand-700 sm:text-4xl">₹12,34,567.00</p>
        <p className="mt-1 text-xs text-muted">twelve lakh, thirty-four thousand…</p>
        <div className="mt-4 flex flex-wrap gap-2 sm:justify-end">
          {["FY 1 Apr – 31 Mar", "PAN", "GSTIN"].map((t) => (
            <span key={t} className="rounded-full border border-brand-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-ink-soft">{t}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function DataCard({ spec }: { spec: CardSpec }) {
  const Icon = spec.icon;
  const points = ["Kept apart from every other business", "Tamper-evident audit trail", "All your books as CSV, any time"];
  return (
    <div className="group flex h-full flex-col rounded-2xl border border-brand-200 bg-linear-to-br from-brand-50 via-white to-white p-6 transition duration-300 hover:-translate-y-1 hover:shadow-(--shadow-pop) sm:p-8">
      <span className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-600 text-white"><Icon className="h-5 w-5" aria-hidden="true" /></span>
      <h3 className="text-lg font-semibold text-ink">{spec.title}</h3>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-soft">{spec.description}</p>
      <ul className="mt-5 grid gap-2 sm:grid-cols-3">
        {points.map((p) => (
          <li key={p} className="flex items-start gap-2 rounded-lg bg-white/80 p-2.5 text-xs font-medium text-ink ring-1 ring-brand-100">
            <Check className="mt-px h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />{p}
          </li>
        ))}
      </ul>
    </div>
  );
}
