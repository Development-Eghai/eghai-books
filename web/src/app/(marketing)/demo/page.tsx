import clsx from "clsx";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { CtaBand } from "@/components/marketing/cta-band";
import { MockupFrame } from "@/components/marketing/mockup-frame";
import { DashboardMockup, WorkspaceMockup } from "@/components/marketing/mockups";
import { BusinessMockup, GstMockup, InvoiceMockup, RegisterMockup, ReportMockup } from "@/components/marketing/mockups-steps";
import { Container, PageHero, Section } from "@/components/marketing/section";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Product demonstrations",
  description:
    "A guided tour of eGhai Books: register, set up your business and GST, see your ready-made workspace, then raise a GST invoice and read your reports.",
  path: "/demo",
});

interface Step {
  id: string;
  title: string;
  text: string;
  points: string[];
  frameTitle: string;
  label: string;
  mockup: ReactNode;
}

const STEPS: Step[] = [
  {
    id: "register",
    title: "Register and verify your email",
    text: "Creating an account takes a minute. We email you a link and a 6-digit code to confirm your address, and either one works.",
    points: ["Name, email, mobile number and password", "Verify with a link or a 6-digit code", "Resend if the first message does not arrive"],
    frameTitle: "Create your account",
    label: "Illustration of an account registration form next to an email verification code entry.",
    mockup: <RegisterMockup />,
  },
  {
    id: "business",
    title: "Set up your business",
    text: "A guided setup asks for the basics about your business and saves your progress after each step, so you can stop and come back.",
    points: ["Business and legal name, type and industry", "Address, PIN code, financial year start and currency", "Saved as you go, so you can resume later"],
    frameTitle: "Business setup",
    label: "Illustration of the business setup form with a five-step progress indicator.",
    mockup: <BusinessMockup />,
  },
  {
    id: "gst",
    title: "Add your GST registration",
    text: "Tell us whether you are registered for GST and record each registration. The GSTIN is checked for format, state code and check digit.",
    points: ["Registration type, state, GSTIN and filing frequency", "Format and checksum check only, not a lookup on the GST portal", "More registrations can be added later"],
    frameTitle: "GST registration",
    label: "Illustration of the GST registration step with a note that the GSTIN check covers format and checksum only.",
    mockup: <GstMockup />,
  },
  {
    id: "workspace",
    title: "Your workspace is ready",
    text: "When you finish, eGhai Books builds your workspace: a standard chart of accounts, default ledgers, voucher types, units, a financial year and your trial subscription.",
    points: ["Standard account groups and default ledgers", "Company, head office and GST registration", "Invite your team with roles when you are ready"],
    frameTitle: "Your workspace",
    label: "Illustration of the standard account groups created automatically, with a checklist of other items set up for you.",
    mockup: <WorkspaceMockup />,
  },
  {
    id: "dashboard",
    title: "Find your way around",
    text: "The dashboard has a company and branch switcher and a getting-started checklist. Figures appear only once there are real records behind them, never as placeholders.",
    points: ["Switch company and branch from one place", "A checklist shows what is done and what is next", "Figures appear only when real records exist behind them"],
    frameTitle: "Dashboard",
    label: "Illustration of the dashboard with a company switcher, summary tiles and a getting-started checklist.",
    mockup: <DashboardMockup />,
  },
  {
    id: "invoice",
    title: "Create a GST invoice",
    text: "Pick a customer, add items from your products and services, and eGhai Books works out the GST on each line from the place of supply. Post the invoice, then print it or save it as a PDF from your browser.",
    points: ["Customer, items, quantity, rate and GST on each line", "CGST and SGST, IGST or UTGST according to place of supply", "Save a draft, or save and post to give it a number"],
    frameTitle: "Sales invoice",
    label: "Illustration of the sales invoice editor with customer fields, an item table and save draft and save and post buttons. Values are placeholders.",
    mockup: <InvoiceMockup />,
  },
  {
    id: "reports",
    title: "See your reports",
    text: "Reports are produced from the entries you have posted, so they always agree with your books.",
    points: ["Trial balance, profit and loss, balance sheet and day book", "Receivables and payables ageing, and a GST summary", "Export to CSV, or export all your books as a zip of CSV files"],
    frameTitle: "Trial Balance",
    label: "Illustration of a trial balance report with opening, debit, credit and closing columns. Values are placeholders.",
    mockup: <ReportMockup />,
  },
];

export default function DemoPage() {
  return (
    <>
      <PageHero
        eyebrow="Product demonstrations"
        title="A guided tour of eGhai Books"
        description="Follow the journey from registration to reports. Each step is illustrated, so you can see what you will do."
        actions={<ButtonLink href="/register" size="lg">Start Free Trial</ButtonLink>}
      />

      <Container className="pt-8">
        <nav aria-label="Tour steps">
          <ol className="flex flex-wrap gap-2">
            {STEPS.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm font-medium text-ink-soft hover:border-brand-300 hover:text-brand-700">
                  <span className="num flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-xs text-white" aria-hidden="true">{i + 1}</span>
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <p className="mt-4 max-w-3xl text-sm text-muted">
          These are illustrations, not recordings or screenshots of real accounts. Names and figures are deliberately left as placeholders.
        </p>
      </Container>

      {STEPS.map((s, i) => (
        <Section key={s.id} id={s.id} tone={i % 2 === 0 ? "white" : "canvas"} labelledBy={`${s.id}-heading`} className="py-10 sm:py-14">
          <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
            <div className={clsx(i % 2 === 1 && "lg:order-2")}>
              <p className="num text-sm font-semibold text-brand-700">Step {i + 1} of {STEPS.length}</p>
              <h2 id={`${s.id}-heading`} className="mt-1 text-2xl font-semibold text-ink">{s.title}</h2>
              <p className="mt-4 text-base leading-relaxed text-ink-soft">{s.text}</p>
              <ul className="mt-4 space-y-2 text-sm text-ink-soft">
                {s.points.map((p) => (
                  <li key={p} className="flex items-start gap-2.5">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" aria-hidden="true" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className={clsx(i % 2 === 1 && "lg:order-1")}>
              <MockupFrame title={s.frameTitle} label={s.label}>
                {s.mockup}
              </MockupFrame>
            </div>
          </div>
        </Section>
      ))}

      <CtaBand
        title="Try it yourself"
        description="Register, verify your email and complete the guided setup with a free trial. Questions first? Send us a message."
        secondary={{ href: "/contact?topic=demo", label: "Ask a question" }}
      />
    </>
  );
}
