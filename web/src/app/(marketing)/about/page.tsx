import Link from "next/link";
import { Eye, Lock, Scale, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/layout";
import { CtaBand } from "@/components/marketing/cta-band";
import { PageHero, Section, SectionHeading } from "@/components/marketing/section";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "About eGhai Books",
  description:
    "eGhai Books is cloud accounting, bookkeeping and GST-billing software for Indian businesses from eGhai | ஈகை. Our principles: accuracy, security, simplicity and honesty.",
  path: "/about",
});

const PRINCIPLES = [
  {
    icon: Scale,
    title: "Accuracy",
    text: "Books must be right. We design accounting around balanced double-entry and keep tax rules explicit rather than approximate. When a check only covers part of the picture, such as a GSTIN format and checksum check, we say exactly what it covers.",
  },
  {
    icon: Lock,
    title: "Security",
    text: "Financial records are sensitive. Each business's data is kept strictly separate, access is role-based and enforced by the server, and important actions are written to a tamper-evident audit trail. We describe our security in plain terms and do not claim certifications we do not hold.",
  },
  {
    icon: Sparkles,
    title: "Simplicity",
    text: "Good software explains itself. We use plain language, guide you through setup, and label unfamiliar accounting and GST terms, so a first-time business owner and a seasoned accountant can both work comfortably.",
  },
  {
    icon: Eye,
    title: "Honesty",
    text: "We tell you what eGhai Books does and what it does not do. Every capability on this website exists today, and we do not publish testimonials, customer counts or ratings we cannot stand behind.",
  },
];

export default function AboutPage() {
  return (
    <>
      <PageHero
        eyebrow="About"
        title="Accounting software for Indian businesses, built carefully"
        description="eGhai Books helps Indian businesses keep their accounts, GST and billing in one cloud workspace. It is designed to be accurate, secure and simple to use."
      />

      <Section labelledBy="what-heading">
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <SectionHeading id="what-heading" title="What eGhai Books is" />
            <div className="mt-4 space-y-4 text-base leading-relaxed text-ink-soft">
              <p>
                eGhai Books is cloud accounting, bookkeeping and GST-billing software for businesses in India, including retailers, wholesalers, distributors, electronics and CCTV dealers, manufacturers and service providers. You open it in a web browser; there is nothing to install.
              </p>
              <p>
                It keeps double-entry books, raises GST tax invoices and purchase bills, tracks what customers owe you and what you owe, and produces your trial balance, profit and loss, balance sheet, GST summary and GSTR-1 / GSTR-3B prepared from the books for you to check and file. It also keeps stock quantities and value for your products. It does not file GST returns or take payments online. The <Link className="font-medium text-brand-700 underline underline-offset-4" href="/features">features page</Link> lists everything it does.
              </p>
            </div>
          </div>
          <div>
            <h2 className="text-2xl font-semibold text-ink">eGhai | ஈகை</h2>
            <div className="mt-4 space-y-4 text-base leading-relaxed text-ink-soft">
              <p>
                eGhai Books is a product of eGhai | ஈகை. <span lang="ta">ஈகை</span> is a Tamil word associated with generosity and giving, and it reflects the spirit in which we want to build useful, fair and dependable software for businesses.
              </p>
            </div>
          </div>
        </div>
      </Section>

      <Section tone="canvas" labelledBy="principles-heading">
        <SectionHeading id="principles-heading" eyebrow="Principles" title="How we build" description="Three principles guide the product, and one guides how we talk about it." />
        <ul className="mt-10 grid gap-5 sm:grid-cols-2">
          {PRINCIPLES.map((p) => {
            const Icon = p.icon;
            return (
              <li key={p.title}>
                <Card className="h-full">
                  <span className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                  <h3 className="text-base font-semibold text-ink">{p.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{p.text}</p>
                </Card>
              </li>
            );
          })}
        </ul>
      </Section>

      <CtaBand secondary={{ href: "/contact", label: "Contact us" }} />
    </>
  );
}
