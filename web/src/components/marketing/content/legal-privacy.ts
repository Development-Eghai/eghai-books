import type { LegalSection } from "../legal-document";
import { LEGAL_ENTITY, NOTICE_EMAIL, OPERATOR, contactLines } from "./legal-entity";

export const PRIVACY_INTRO =
  "This Privacy Policy explains what personal data eGhai Books collects, why, who it is shared with, how long it is kept and how you can use your rights under the Digital Personal Data Protection Act, 2023 and other Indian law.";

const location = LEGAL_ENTITY.dataLocation.trim();

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    id: "who-we-are",
    heading: "Who we are and what this policy covers",
    paragraphs: [
      `eGhai Books is operated by ${OPERATOR} ("eGhai", "we", "us"). This policy applies to this website, to registering for and using eGhai Books, and to messages you send us.`,
      "There are two kinds of personal data in eGhai Books, and our role differs for each:",
    ],
    bullets: [
      "Data about you as a user (your account, sign-ins, messages to us): eGhai decides why and how it is processed, so we are the Data Fiduciary under the Digital Personal Data Protection Act, 2023 (\"DPDP Act\"). This policy describes that processing.",
      "Personal data inside your business records (for example the names, phone numbers and addresses of your customers, suppliers or employees): your business decides what to enter and why, so it is the Data Fiduciary. eGhai processes that data only on your business's behalf, as its Data Processor, as set out on the Data Protection page.",
    ],
  },
  {
    id: "information-we-collect",
    heading: "Personal data we collect",
    bullets: [
      "Account details: full name, email address, mobile number, country, and your password (stored only as a one-way hash that cannot be turned back into the password).",
      "Business details you give during setup: business and legal name, type of organisation, industry, address, PAN, GSTIN, financial year, currency, language and time zone, and the logo you upload.",
      "Team details: names, email addresses and roles of the people you invite.",
      "Sign-in and security data: IP address, browser and device information, sign-in times, failed sign-in attempts, session records, two-step sign-in settings, and an audit trail of important actions in your business.",
      "Support and contact data: what you write to us through the contact form or support, with your name, email, optional phone number and the IP address the message came from.",
      "Billing data for paid plans: the name, address and GSTIN to be shown on our invoices, and payment references.",
    ],
    after: ["We do not ask for, and you should not enter, passwords of other systems, card numbers or other data that the service does not need."],
  },
  {
    id: "how-we-use",
    heading: "Why we use it",
    bullets: [
      "To create your account, verify your email address, set up your business workspace and let you sign in.",
      "To provide the features of the service, including team invitations, roles and plan limits.",
      "To keep the service and your account secure: detecting and preventing unauthorised access, fraud and abuse, limiting repeated attempts and keeping security logs and an audit trail.",
      "To answer your questions and support requests.",
      "To arrange, invoice and administer paid plans, and to keep accounting and tax records as the law requires.",
      "To send service messages, such as email verification codes, invitations, security alerts, notices about your plan and changes to our terms. These are not marketing.",
      "To understand faults and improve the service, using records about how the system performs rather than the contents of your books.",
      "To comply with the law and with lawful requests of authorities.",
    ],
    after: [
      "We do not sell personal data, we do not use it for advertising, and we do not use the contents of your business records for our own purposes or to train any artificial-intelligence model.",
    ],
  },
  {
    id: "basis",
    heading: "Consent and other lawful grounds",
    paragraphs: [
      "We process your personal data with your consent, which you give when you register and accept this policy, and for the legitimate uses permitted by Section 7 of the DPDP Act, such as using data you have voluntarily provided for the purpose you provided it, meeting legal obligations, and responding to emergencies.",
      "You may withdraw consent at any time by writing to us (see the last section). Withdrawal does not affect processing already done. Because the service cannot run without an account, withdrawing consent for account data means we will close your account, after giving you the chance to export your books.",
    ],
  },
  {
    id: "cookies",
    heading: "Cookies and browser storage",
    bullets: [
      "A session cookie keeps you signed in, and a security cookie protects forms against cross-site request forgery. Both are strictly necessary and cannot be switched off.",
      "Your browser's local storage keeps interface preferences on your device, such as which menu sections are open, whether the sidebar is collapsed, and your business's name and logo version so that the loading screen can show your logo. This information stays on your device and is cleared when you sign out or clear your browser data.",
      "We do not use advertising or tracking cookies, and we do not use third-party analytics. If that ever changes, we will update this policy and ask for your consent first where the law requires it.",
    ],
  },
  {
    id: "sharing",
    heading: "Who we share personal data with",
    bullets: [
      "Service providers who help us run eGhai Books, such as cloud hosting and email delivery. They process data only on our instructions, under written obligations of confidentiality and security, and only as needed to provide their service.",
      "Users of your business account, who see data according to the roles you give them.",
      "Professional advisers, such as auditors and lawyers, under duties of confidentiality.",
      "Government authorities, courts and law-enforcement agencies, when the law requires it, for example under the Information Technology Act, 2000 or a valid legal order.",
      "A company that takes over the eGhai Books business, which must protect the data as this policy describes. We will tell you before that happens.",
    ],
    after: [`A current list of our service providers is available on request at ${NOTICE_EMAIL}.`],
  },
  {
    id: "location",
    heading: "Where data is stored",
    paragraphs: [
      location
        ? `Data in eGhai Books is stored in ${location}.`
        : "Data in eGhai Books is stored on the servers of our cloud hosting provider.",
      "If any of our providers processes data outside India, we will make sure that it is permitted under the DPDP Act and any restrictions notified by the Government of India, and that the data is protected as this policy describes.",
    ],
  },
  {
    id: "retention",
    heading: "How long we keep personal data",
    bullets: [
      "Account and business data: for as long as your business account exists. This includes periods when the account is read-only or paused after a plan ends, so that you can renew or export your books.",
      "After you ask us to close your business account: we keep the data for 30 days, so that you can change your mind or export it, and then delete it. Encrypted backup copies are overwritten in the normal backup cycle within a further 30 days.",
      "Accounts whose plan has ended more than 12 months earlier: we may close them after giving the owner at least 30 days' notice by email, and then delete the data as above.",
      "Security logs, sign-in records and the audit trail: at least one year, and for longer where needed to investigate an incident or as the law requires.",
      "Our own invoices and billing records: for as long as tax and company laws require us to keep them (currently up to eight years).",
      "Contact-form and support messages: up to two years after the conversation ends, unless they are needed for a dispute.",
    ],
    after: [
      "Your own obligation to keep books of account for the period required by GST, income-tax or company law remains yours. Please export and keep a copy of your books before an account is closed.",
    ],
  },
  {
    id: "security",
    heading: "How we protect personal data",
    bullets: [
      "All connections to the service are encrypted (HTTPS).",
      "Passwords are stored only as strong one-way hashes (Argon2id). Sign-in tokens are stored only as hashes, and two-step sign-in secrets are encrypted.",
      "Each business's data is kept separate from every other business's by the database itself (row-level security), in addition to checks in the application.",
      "Role-based permissions are enforced by the server, and every sign-in can be protected with two-step sign-in.",
      "Important actions are recorded in an audit trail designed so that any edit or deletion of past entries can be detected.",
      "Repeated sign-in attempts are limited and accounts are temporarily locked after repeated failures.",
      ...(LEGAL_ENTITY.backupsRunning ? ["Backups are encrypted before they are stored and are kept for 30 days."] : []),
      "Access by eGhai staff is limited to what their role needs and is kept separate from customer accounts.",
    ],
    after: ["No system is completely secure. We do not claim any security certification."],
  },
  {
    id: "breach",
    heading: "If a personal data breach happens",
    paragraphs: [
      "If a breach affects your personal data, we will tell you without delay, explaining what happened, the likely consequences, what we are doing about it and what you can do to protect yourself. We will also report it to the Data Protection Board of India and to CERT-In as the law requires.",
    ],
  },
  {
    id: "your-rights",
    heading: "Your rights",
    paragraphs: ["Under the DPDP Act you have the right to:"],
    bullets: [
      "get a summary of the personal data we process about you, what we do with it, and who we have shared it with;",
      "have inaccurate or incomplete data corrected, completed or updated (much of it you can change yourself in the app);",
      "have your personal data erased when it is no longer needed for the purpose it was collected for, unless the law requires us to keep it;",
      "withdraw consent, as described above;",
      "have your grievances redressed by us; and",
      "nominate another person to exercise these rights on your behalf in the event of your death or incapacity.",
    ],
    after: [
      "To use a right, write to the Grievance Officer from the email address on your account (we may ask you to verify your identity). We will respond within 15 days at the latest. If you are not satisfied with our response, you may complain to the Data Protection Board of India.",
      "If your request is about personal data inside a business's records (for example you are a customer of a business that uses eGhai Books), please contact that business first, because it decides how that data is used. We will help it respond.",
    ],
  },
  {
    id: "children",
    heading: "Children",
    paragraphs: ["eGhai Books is a business service for people aged 18 or over. We do not knowingly collect personal data of children. If you believe a child has given us personal data, contact us and we will delete it."],
  },
  {
    id: "changes",
    heading: "Changes to this policy",
    paragraphs: [
      "We may update this policy, for example when we add features or when the law changes. We will change the effective date and version on this page, and we will tell account owners about material changes by email or in the app before they take effect.",
    ],
  },
  {
    id: "grievance",
    heading: "Grievance Officer and contact",
    paragraphs: [
      "For any question, request or complaint about your personal data, contact our Grievance Officer. We acknowledge complaints within 24 hours and resolve them within 15 days.",
      ...contactLines(),
    ],
  },
];
