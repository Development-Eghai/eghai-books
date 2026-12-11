import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Container } from "./section";

/** Final call-to-action band. Both buttons are real links (register / explore). */
export function CtaBand({
  title = "Ready to set up your business on eGhai Books?",
  description = "Create your account, verify your email and complete the guided business and GST setup. Start with a free trial.",
  secondary,
}: { title?: string; description?: ReactNode; secondary?: { href: string; label: string } }) {
  return (
    <section aria-labelledby="cta-heading" className="bg-white py-14 sm:py-20">
      <Container>
        <div className="relative isolate overflow-hidden rounded-3xl border border-brand-100 bg-linear-to-br from-brand-50 via-white to-gold-200/40 px-6 py-10 sm:px-10 sm:py-14">
          <div aria-hidden="true" className="ledger-rules-light absolute inset-0 -z-10" />
          <div aria-hidden="true" className="absolute -right-24 -top-32 -z-10 h-96 w-96 rounded-full bg-brand-200/50 blur-3xl" />
          <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-2xl">
              <h2 id="cta-heading" className="text-2xl font-semibold leading-tight text-ink sm:text-3xl">{title}</h2>
              <p className="mt-3 text-base leading-relaxed text-ink-soft">{description}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/register" size="lg" className="shadow-lg shadow-brand-600/20">Start Free Trial</ButtonLink>
              {secondary && <ButtonLink href={secondary.href} size="lg" variant="secondary">{secondary.label}</ButtonLink>}
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
