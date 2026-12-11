import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/components/ui/layout";
import { ContactForm } from "@/components/marketing/contact-form";
import { Container, PageHero } from "@/components/marketing/section";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Contact us",
  description: "Send a message to the eGhai Books team about pricing, plans, subscribing or getting started.",
  path: "/contact",
});

export default function ContactPage() {
  return (
    <>
      <PageHero
        eyebrow="Contact"
        title="Talk to the eGhai Books team"
        description="Questions about plans, your industry or getting started? Send us a message and we will reply by email."
      />
      <Container className="py-10 sm:py-14">
        <div className="grid gap-8 lg:grid-cols-[1.6fr_1fr]">
          <Card className="sm:!p-7">
            <h2 className="mb-5 text-xl font-semibold text-ink">Send a message</h2>
            <Suspense fallback={<p className="text-sm text-muted" role="status">Loading form…</p>}>
              <ContactForm />
            </Suspense>
          </Card>
          <aside className="space-y-4" aria-label="Other ways to get help">
            <Card>
              <h2 className="text-base font-semibold text-ink">Looking for an answer fast?</h2>
              <ul className="mt-3 space-y-2 text-sm">
                <li><Link href="/faq" className="font-medium text-brand-700 underline-offset-4 hover:underline">Frequently asked questions</Link></li>
                <li><Link href="/help" className="font-medium text-brand-700 underline-offset-4 hover:underline">Help centre guides</Link></li>
                <li><Link href="/pricing" className="font-medium text-brand-700 underline-offset-4 hover:underline">Plans and pricing</Link></li>
              </ul>
            </Card>
            <Card>
              <h2 className="text-base font-semibold text-ink">What happens next</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                Your message is saved and read by the eGhai team. We reply to the email address you provide. Please include enough detail for us to help.
              </p>
            </Card>
            <Card>
              <h2 className="text-base font-semibold text-ink">Ready to try it?</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                You do not need to contact us first. <Link href="/register" className="font-medium text-brand-700 underline-offset-4 hover:underline">Start a free trial</Link> whenever you like.
              </p>
            </Card>
          </aside>
        </div>
      </Container>
    </>
  );
}
