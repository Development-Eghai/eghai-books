import type { LegalSection } from "../legal-document";
import { COURTS_CITY, NOTICE_EMAIL, OPERATOR, contactLines } from "./legal-entity";

export const TERMS_INTRO =
  "These Terms of Service are the agreement between your business and eGhai for the use of eGhai Books. Please read them carefully: by creating an account or using the service you accept them.";

export const TERMS_SECTIONS: LegalSection[] = [
  {
    id: "about",
    heading: "About these Terms",
    paragraphs: [
      `eGhai Books (the "service") is provided by ${OPERATOR} ("eGhai", "we", "us" or "our"). These Terms, together with the Privacy Policy, the Refund & Cancellation Policy and the Data Protection page, form the agreement between eGhai and the person or business that registers for the service ("you" or "your").`,
      "You accept these Terms when you tick the box to accept them during registration, or when you use the service. If you register or use the service for a business, you confirm that you are authorised to accept these Terms on its behalf, and \"you\" then means that business.",
      "eGhai Books is meant for business use. To the extent permitted by law, the Consumer Protection Act, 2019 does not apply to it, because the service is used for commercial purposes.",
      "These Terms are an electronic record under the Information Technology Act, 2000 and the rules made under it. They do not need a physical or digital signature.",
    ],
  },
  {
    id: "definitions",
    heading: "Words used in these Terms",
    bullets: [
      "\"Business account\": the workspace created for your business, including its companies, branches, users and settings.",
      "\"Owner\": the user who created the business account, or to whom ownership has been transferred.",
      "\"Users\": the people the owner or an administrator invites to the business account.",
      "\"Your data\": the business records and other content you or your users enter into the service, such as ledgers, vouchers, invoices, bills, items, customers and suppliers.",
      "\"Plan\": the subscription or trial that applies to your business account, with its features, limits, period and price.",
    ],
  },
  {
    id: "the-service",
    heading: "The service",
    paragraphs: [
      "eGhai Books is a cloud service for accounting, bookkeeping, GST billing, inventory and reports. The features available to you depend on your plan and are described on the features and pricing pages.",
      "The service is a software tool. It records and calculates what you enter. It does not give tax, accounting, legal or financial advice, and it does not replace a qualified professional.",
    ],
  },
  {
    id: "not-included",
    heading: "What the service does not do",
    bullets: [
      "It does not file GST returns or any other return with any government portal.",
      "It does not generate e-invoices (IRN) or e-way bills, and it is not connected to the GST, e-invoice or e-way bill systems.",
      "A GSTIN check in eGhai Books confirms only the format, state code and check digit. It does not confirm that a registration exists, is active or belongs to the party named.",
      "It does not collect, hold or transfer money. Bank details and UPI QR codes shown on your invoices are the ones you enter, and payments go directly between your customer and you.",
      "\"Share by Email\" and \"Share on WhatsApp\" open your own email or WhatsApp app with a message you can edit. eGhai does not send those messages and is not responsible for their delivery.",
    ],
  },
  {
    id: "accounts",
    heading: "Registration, eligibility and account security",
    bullets: [
      "You must be at least 18 years old and able to enter a binding contract under Indian law.",
      "You must give true, complete and current information, including a working email address, and keep it up to date.",
      "Keep your password secret and do not share accounts. We recommend turning on two-step sign-in (an authenticator app), which the service offers.",
      "You are responsible for everything done through your business account, including by users you invite, except where it is caused by our breach of these Terms.",
      `Tell us immediately at ${NOTICE_EMAIL} if you suspect that an account has been used without permission.`,
    ],
  },
  {
    id: "team-access",
    heading: "Users, roles and permissions",
    paragraphs: [
      "The owner and administrators decide who is invited, what role each user has and which companies and branches they can access. They are responsible for removing access that is no longer needed, for example when an employee leaves.",
      "The number of users, companies and branches you can have, and the features you can use, are limited by your plan.",
    ],
  },
  {
    id: "trial",
    heading: "Free trial",
    paragraphs: [
      "We may offer a free trial for the period shown on the pricing page or during registration. A trial is free of charge. It may have lower limits than paid plans, and we may change or end trial offers for new sign-ups at any time.",
      "When a trial ends, the business account moves to the access described under \"Expiry and renewal\" below until a paid plan is activated. Your data is not deleted when a trial ends.",
    ],
  },
  {
    id: "fees",
    heading: "Plans, fees, invoices and taxes",
    bullets: [
      "Current plans and prices are shown on the pricing page. The price and period that apply to you are the ones stated in the order, quotation or invoice we issue for your subscription.",
      "Paid plans are arranged with the eGhai team. No payment is taken on this website. Fees are payable in advance for the subscription period, by the payment method and within the time stated on our invoice.",
      "Prices are in Indian rupees. Where a price is shown \"plus GST\", GST is charged in addition at the applicable rate. We issue a GST tax invoice for every payment. If you give us your GSTIN, it is shown on the invoice so that you can claim input tax credit where the law allows.",
      "If tax is required to be deducted at source, you must deduct it correctly and give us the TDS certificate in time.",
      "We never charge you automatically. Each renewal is a new invoice that you choose to pay.",
      "We may change prices for future periods. A change does not affect a period you have already paid for, and we will tell you before it applies to your renewal.",
      "Refunds are governed by the Refund & Cancellation Policy.",
    ],
  },
  {
    id: "expiry",
    heading: "Expiry and renewal",
    paragraphs: [
      "If a trial or paid period ends without renewal, we may allow a short grace period. After that, depending on our settings at the time, the business account becomes read-only (you can view and export your data but cannot add or change records) or access is paused until the plan is renewed.",
      "In both cases you can still export your books, and your data is kept as described in the Privacy Policy. Renewing the plan restores full access.",
    ],
  },
  {
    id: "your-data",
    heading: "Your data",
    bullets: [
      "You own your data. Nothing in these Terms transfers ownership of your data to eGhai.",
      "You give eGhai a limited permission to store, copy, process and display your data only as needed to provide, secure, support and maintain the service for you, and to meet legal obligations. We do not sell your data or use it for advertising.",
      "You can export all your books as a zip of CSV files at any time, including while the account is read-only.",
      "Where your data includes personal data of other people (for example your customers, suppliers or employees), you are responsible for having the right to enter it. We process it on your behalf as described on the Data Protection page.",
      "You should keep your own copies of your books. Tax and company laws may require you to keep accounts for a number of years, and that obligation remains yours.",
    ],
  },
  {
    id: "responsibilities",
    heading: "Your responsibility for records, tax and compliance",
    paragraphs: [
      "You are responsible for the accuracy and completeness of what you enter, for checking the figures, tax rates, HSN/SAC codes, place of supply and other details on your documents, and for your returns, filings, payments and compliance under GST, income-tax, company and other laws.",
      "Calculations in the service follow the rules and the data you enter. Tax rules change, and settings that were right once may become wrong. Check important results with a qualified professional.",
    ],
  },
  {
    id: "acceptable-use",
    heading: "Acceptable use",
    paragraphs: ["You and your users must not:"],
    bullets: [
      "use the service for anything unlawful, including fake invoices, bogus input-tax-credit claims, money laundering or any other fraud;",
      "enter data you have no right to use, or content that is unlawful, defamatory, obscene or infringes anyone's rights;",
      "try to access another business's data, another user's account or any part of the service you are not authorised to use, or bypass security, permissions or plan limits;",
      "probe, scan or test the service for vulnerabilities without our prior written permission, or interfere with or overload it;",
      "upload viruses or other harmful code, or use automated means to access the service other than the features we provide;",
      "copy, sell, rent, sub-license or reverse-engineer the service, or use it to build a competing product, except to the extent the law allows; or",
      "remove or alter any eGhai logo, trademark or legal notice.",
    ],
    after: ["If you find a security weakness, please report it to us privately so that we can fix it."],
  },
  {
    id: "confidentiality",
    heading: "Confidentiality",
    paragraphs: [
      "We treat your data as confidential. Only staff and service providers who need access to provide or support the service may access it, and they are bound by confidentiality obligations. We disclose your data to others only as set out in the Privacy Policy, for example where the law requires it.",
      "You will keep confidential any non-public information about the service that we share with you, such as pricing quotations made specially for you.",
    ],
  },
  {
    id: "ip",
    heading: "Intellectual property and feedback",
    paragraphs: [
      "eGhai and its licensors own the service, including its software, design, text, documentation, and the eGhai name and logo. Subject to these Terms and payment of applicable fees, we give you a limited, non-exclusive, non-transferable right to use the service for your internal business purposes during your plan. All rights not expressly given are reserved.",
      "Your business name and logo remain yours. You give us permission to show them inside your business account and on the documents you create.",
      "If you send us suggestions or feedback, we may use them without any obligation to you.",
    ],
  },
  {
    id: "availability",
    heading: "Availability, support and changes to the service",
    paragraphs: [
      "We work to keep the service available and secure, but we do not guarantee that it will be uninterrupted, timely or error-free, and we do not offer an uptime guarantee unless we agree one with you in writing. We may carry out planned maintenance, preferably outside Indian business hours, and urgent maintenance when needed.",
      "We provide support through the support section of the app and the contact form, on Indian working days.",
      "We may improve, change or remove features. If a change materially reduces a feature you are paying for during a paid period, we will tell you in advance and, if you then cancel, refund the unused part of that period as set out in the Refund & Cancellation Policy.",
    ],
  },
  {
    id: "third-parties",
    heading: "Third-party services",
    paragraphs: [
      "The service may let you use or link to services run by others, such as your email app, WhatsApp, UPI apps or banks. Those services are governed by their own terms, and eGhai is not responsible for them.",
    ],
  },
  {
    id: "disclaimers",
    heading: "Disclaimers",
    paragraphs: [
      "To the fullest extent permitted by law, the service is provided \"as is\" and \"as available\". We exclude all warranties and conditions not expressly stated in these Terms, including implied warranties of merchantability, fitness for a particular purpose and non-infringement. We do not warrant that the service will meet every requirement of your business or of any law, or that it will be free of errors.",
    ],
  },
  {
    id: "liability",
    heading: "Limitation of liability",
    bullets: [
      "Neither party is liable to the other for indirect, incidental, special or consequential loss, or for loss of profits, revenue, business, goodwill or anticipated savings, even if it was foreseeable.",
      "eGhai is not liable for any tax, interest, penalty or other amount you have to pay because of figures, rates, documents or filings that you prepared or relied on.",
      "eGhai's total liability for all claims arising out of or relating to the service or these Terms is limited to the fees you actually paid to eGhai for the service in the twelve months before the event giving rise to the claim, or ₹1,000 if you have paid no fees.",
      "Nothing in these Terms limits liability for fraud, or any liability that cannot be limited under applicable law.",
    ],
  },
  {
    id: "indemnity",
    heading: "Indemnity",
    paragraphs: [
      "You will indemnify eGhai against claims, losses and reasonable costs (including legal fees) brought by third parties or authorities that arise from your data, your breach of these Terms or of the law, or the conduct of your users, except to the extent caused by eGhai.",
    ],
  },
  {
    id: "termination",
    heading: "Suspension and termination",
    bullets: [
      "You may stop using the service at any time, and you may ask us to close your business account. How cancellations and refunds work is set out in the Refund & Cancellation Policy.",
      "We may suspend access, wholly or partly, if we reasonably believe that it is needed to protect the service, other customers or the public, if the law or an authority requires it, or if fees are overdue. Where practical we will tell you first and give you time to fix the problem.",
      "We may terminate these Terms by notice if you materially breach them and do not remedy the breach within 15 days of our notice, or immediately for fraud or other serious unlawful use. We may also end the service for convenience by giving you at least 30 days' notice and refunding fees for any unused paid period.",
      "When the agreement ends, your right to use the service ends. You will have the time described in the Privacy Policy to export your data before it is deleted. Sections that by their nature should survive (such as fees owed, liability, indemnity and governing law) survive termination.",
    ],
  },
  {
    id: "force-majeure",
    heading: "Events beyond our control",
    paragraphs: [
      "Neither party is responsible for a delay or failure caused by events beyond its reasonable control, such as natural disasters, epidemics, war, riots, government action, failures of power, internet or hosting providers, or large-scale cyber attacks, provided it takes reasonable steps to reduce the effect. This does not excuse payment of fees already due.",
    ],
  },
  {
    id: "law",
    heading: "Governing law and disputes",
    paragraphs: [
      "These Terms are governed by the laws of India.",
      "If a dispute arises, please contact us first. Both parties will try in good faith to resolve it within 30 days of written notice.",
      `If it is not resolved, it will be referred to arbitration by a sole arbitrator appointed by mutual agreement under the Arbitration and Conciliation Act, 1996. The seat and venue of arbitration will be ${COURTS_CITY}, and the proceedings will be in English. Subject to this, the courts at ${COURTS_CITY} have exclusive jurisdiction. Either party may seek urgent interim relief from a competent court.`,
    ],
  },
  {
    id: "general",
    heading: "General",
    bullets: [
      "These Terms, with the policies they refer to and any order or invoice for your plan, are the entire agreement between us about the service. If an order signed by both parties conflicts with these Terms, the order applies for that conflict.",
      "You may not transfer this agreement without our written consent. We may transfer it to a company that takes over the service, and we will tell you if we do.",
      "If any part of these Terms is found unenforceable, the rest continues in effect. Not enforcing a right immediately does not waive it.",
      `We send notices to the email address of the owner of the business account or show them in the app. You can send notices to ${NOTICE_EMAIL}.`,
      "Nothing in these Terms creates a partnership, agency or employment relationship between us.",
    ],
  },
  {
    id: "changes",
    heading: "Changes to these Terms",
    paragraphs: [
      "We may update these Terms from time to time. We will change the effective date and version at the top of this page. For material changes, we will tell the owner of each business account by email or in the app at least 15 days before they take effect, unless a change is required sooner by law. If you continue to use the service after a change takes effect, you accept the updated Terms. If you do not agree, you may stop using the service and cancel as described in the Refund & Cancellation Policy.",
    ],
  },
  {
    id: "contact",
    heading: "Contact and grievances",
    paragraphs: [
      "If you have a question or complaint about the service or these Terms, contact us. Our Grievance Officer will acknowledge your complaint within 24 hours and try to resolve it within 15 days.",
      ...contactLines(),
    ],
  },
];
