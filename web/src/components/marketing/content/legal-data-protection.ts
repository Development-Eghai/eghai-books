import type { LegalSection } from "../legal-document";
import { LEGAL_ENTITY, NOTICE_EMAIL, contactLines } from "./legal-entity";

export const DATA_PROTECTION_INTRO =
  "Accounting data is sensitive. This page explains who controls the data in eGhai Books, how each business's data is kept apart and protected, and the commitments eGhai makes when it processes personal data on your business's behalf.";

export const DATA_PROTECTION_SECTIONS: LegalSection[] = [
  {
    id: "roles",
    heading: "Who controls which data",
    bullets: [
      "Your account information (who you are, how to reach you, how you sign in): eGhai decides how it is used to run the service, as the Data Fiduciary. The Privacy Policy describes this.",
      "Your business records (ledgers, vouchers, invoices, bills, items, customers, suppliers and reports): your business decides what to enter and why. For personal data in those records, your business is the Data Fiduciary and eGhai is its Data Processor under the Digital Personal Data Protection Act, 2023.",
      "Your business is responsible for having a lawful basis to enter personal data of its customers, suppliers and employees, and for answering their requests about it.",
    ],
  },
  {
    id: "processing-terms",
    heading: "Our commitments as your Data Processor",
    paragraphs: ["When eGhai processes personal data inside your business records, we will:"],
    bullets: [
      "process it only to provide, secure, support and maintain the service for you, following your use of the service as your instructions, and never for our own purposes;",
      "make sure that staff and service providers who can access it are bound by confidentiality and only access it when needed;",
      "use only service providers who are bound by written terms that protect the data at least as well as this page does;",
      "protect it with the security measures described below;",
      "help you respond to requests from people whose data is in your records, and to meet your own obligations under the law;",
      "tell you without undue delay if we become aware of a breach affecting it, with the information you need to meet your own obligations; and",
      "at the end of the service, let you export it and then delete it as set out in the Privacy Policy, unless the law requires us to keep it.",
    ],
  },
  {
    id: "separation",
    heading: "Each business's data is kept apart",
    paragraphs: [
      "Every business account is a separate tenant. The separation is enforced by the database itself through row-level security, in addition to checks in the application, so that one business's records cannot be read by another even if an application check were to fail.",
    ],
  },
  {
    id: "access",
    heading: "Access control",
    bullets: [
      "Role-based permissions decide what each user can see and do, and the server enforces them. Owners can also create custom roles on plans that include them.",
      "Users can be limited to particular companies and branches.",
      "Every user can protect sign-in with two-step sign-in (an authenticator app).",
      "eGhai staff use a separate administration console with its own accounts. It manages business accounts, plans and licences and does not display your books, and the actions taken in it are recorded in an audit trail.",
    ],
  },
  {
    id: "audit",
    heading: "Audit trail",
    paragraphs: [
      "Important actions, such as sign-ins, inviting users, changing settings and posting or cancelling documents, are recorded in an audit trail. Each entry is linked to the one before it, so that any later edit, deletion or re-ordering of the history can be detected. Business owners can view their business's audit trail in the app.",
    ],
  },
  {
    id: "security",
    heading: "Security measures",
    bullets: [
      "Encrypted connections (HTTPS) for all traffic.",
      "Passwords stored only as one-way Argon2id hashes; sign-in tokens stored only as hashes; two-step sign-in secrets encrypted.",
      "Protection against cross-site request forgery, and strict security headers on every response.",
      "Limits on repeated requests, and temporary lock-out after repeated failed sign-ins.",
      "Email verification before a business workspace is created.",
      ...(LEGAL_ENTITY.backupsRunning ? ["Encrypted backups, kept for 30 days, and restore tests."] : []),
      "Uploaded logos are checked by their content and only real PNG, JPEG or WebP images are accepted.",
    ],
    after: ["These are measures in place today. No system is completely secure, and we do not claim any security certification."],
  },
  {
    id: "location",
    heading: "Where data is stored",
    paragraphs: [
      LEGAL_ENTITY.dataLocation.trim()
        ? `Data in eGhai Books is stored in ${LEGAL_ENTITY.dataLocation}.`
        : "Data in eGhai Books is stored on the servers of our cloud hosting provider.",
    ],
  },
  {
    id: "providers",
    heading: "Service providers",
    paragraphs: [
      `We use a small number of service providers, such as cloud hosting and email delivery. They process data only to provide their service to us. A current list is available on request at ${NOTICE_EMAIL}, and we will update it before adding a provider that processes your business records.`,
    ],
  },
  {
    id: "incidents",
    heading: "Security incidents",
    paragraphs: [
      "We monitor the service for security events and keep security logs for at least one year. If an incident affects your data, we will tell the owner of your business account without undue delay, explaining what happened, what data is affected, what we are doing and what you should do. We report cyber-security incidents to CERT-In within the time the law requires, and personal data breaches to the Data Protection Board of India as the DPDP Act requires.",
    ],
  },
  {
    id: "export",
    heading: "Export, return and deletion",
    paragraphs: [
      "You can export all your books at any time as a zip of CSV files, including while an account is read-only after a plan ends. Your data is never held back because of an unpaid fee.",
      "When an account is closed, we keep the data for 30 days and then delete it, and backup copies are overwritten within a further 30 days, as set out in the Privacy Policy.",
    ],
  },
  {
    id: "rights",
    heading: "Requests about personal data",
    paragraphs: [
      "You can ask to see, correct or erase your own personal data, withdraw consent or raise a grievance, as described in the Privacy Policy. Requests about personal data inside a business's records should go to that business first, because it controls them; we will help it respond.",
    ],
  },
  {
    id: "not-claimed",
    heading: "What we do not claim",
    bullets: [
      "We do not hold an ISO 27001, SOC 2 or other security certification.",
      "We do not offer an uptime guarantee unless we agree one with you in writing.",
      "This page describes our practices; it is not legal advice about your own obligations.",
    ],
  },
  {
    id: "contact",
    heading: "Grievance and contact",
    paragraphs: contactLines(),
  },
];
