import type { LegalSection } from "../legal-document";
import { OPERATOR, contactLines } from "./legal-entity";

export const REFUND_INTRO =
  "This policy explains how the free trial, payments, cancellation and refunds work for eGhai Books. No payment is taken on this website, and we never charge you automatically.";

export const REFUND_SECTIONS: LegalSection[] = [
  {
    id: "overview",
    heading: "Overview",
    paragraphs: [
      `eGhai Books is provided by ${OPERATOR}. It offers a free trial and paid subscription plans. Plans, prices and limits are shown on the pricing page. Paid plans are arranged with the eGhai team, who activate them for your business once payment is received.`,
      "This policy forms part of the Terms of Service.",
    ],
  },
  {
    id: "free-trial",
    heading: "Free trial",
    paragraphs: [
      "The free trial costs nothing, and no payment details are asked for. Its length is shown on the pricing page and during registration. You can stop at any time during the trial and nothing is owed.",
      "When the trial ends, your data is not deleted. The account becomes read-only or is paused until a paid plan is activated, and you can still export your books.",
    ],
  },
  {
    id: "paid-plans",
    heading: "Paying for a plan",
    bullets: [
      "Contact us to choose a plan. We send you an invoice or quotation stating the plan, the subscription period (for example monthly or yearly), the price and the GST.",
      "Pay by the method and within the time shown on the invoice. The plan is activated for the period paid for, normally within one working day of the payment reaching us.",
      "We issue a GST tax invoice for every payment.",
      "We do not store card details and we never charge you automatically. To renew, you pay a new invoice before the current period ends.",
    ],
  },
  {
    id: "cancellation",
    heading: "Cancelling",
    bullets: [
      "You can cancel at any time by telling us that you do not want to renew. Because there are no automatic charges, simply not paying the renewal invoice also ends the plan at the end of the paid period.",
      "Your plan continues with full access until the end of the period you have paid for.",
      "After that, the account becomes read-only or is paused, and you can still export your books.",
      "If you also want the account closed and your data deleted, ask us; see \"Your data after cancellation\" below.",
    ],
  },
  {
    id: "refunds",
    heading: "Refunds",
    paragraphs: [
      "Because you can use the free trial to try eGhai Books before paying, subscription fees are generally not refundable once the paid period has started, including for unused time if you stop using the service part-way through a period. We give refunds in these cases:",
    ],
    bullets: [
      "Duplicate or mistaken payment: if you paid twice for the same invoice, or paid more than the invoice amount, we refund the excess in full.",
      "Plan not activated: if we have not activated your paid plan within 7 days of receiving your payment, and you ask us to, we refund the payment in full.",
      "Service ended by us: if we end the service for reasons other than your breach of the Terms, we refund the fees for the unused part of the paid period, worked out day by day.",
      "Material reduction of a feature: if we materially reduce a feature you are paying for during a paid period and you cancel because of it, we refund the fees for the unused part of that period, worked out day by day.",
      "Where the law requires a refund.",
    ],
    after: ["No refund is given when an account is suspended or terminated because of a breach of the Terms, such as fraud or misuse."],
  },
  {
    id: "how-to-request",
    heading: "How to ask for a refund",
    paragraphs: [
      "Write to us within 30 days of the payment (or of the event that entitles you to a refund) from the email address of the account owner, with your business name, the invoice number, the payment reference and the reason.",
      "We acknowledge requests within 24 hours. Once a refund is approved, we pay it to the original payment method or to the bank account the payment came from within 7 working days. The time your bank takes to credit it is outside our control.",
    ],
  },
  {
    id: "taxes",
    heading: "GST on refunds",
    paragraphs: [
      "Where we refund an amount on which GST was charged, we issue a GST credit note and refund the GST along with it, in line with GST law.",
    ],
  },
  {
    id: "upgrades",
    heading: "Changing plans",
    bullets: [
      "Upgrade: you can move to a higher plan at any time. We invoice the difference for the rest of the current period, or start a new period, as agreed with you.",
      "Downgrade: a move to a lower plan takes effect from the next period. Make sure your usage (users, companies, branches) fits the lower plan's limits before then.",
    ],
  },
  {
    id: "data-after",
    heading: "Your data after cancellation",
    paragraphs: [
      "Ending a plan does not delete your data. You can export all your books as a zip of CSV files at any time, including while the account is read-only.",
      "If you ask us to close the account, we keep the data for 30 days so that you can change your mind or export it, and then delete it, as described in the Privacy Policy.",
    ],
  },
  {
    id: "changes",
    heading: "Changes to this policy",
    paragraphs: [
      "We may update this policy. Changes do not affect payments made before the change. We will change the effective date and version on this page and tell account owners about material changes.",
    ],
  },
  {
    id: "contact",
    heading: "Contact",
    paragraphs: contactLines(),
  },
];
