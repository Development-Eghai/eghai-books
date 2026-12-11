import { ALL_ITEMS } from "@/components/app/modules";
import { HELP_GROUP_ORDER, MODULE_HELP } from "@/lib/moduleHelp";

export interface HelpGuide {
  id: string;
  category: string;
  title: string;
  summary: string;
  steps?: string[];
  notes?: string[];
  /** Screen guides only: the app menu group, the screen's own name, its address in the app, why it exists and its words. */
  group?: string;
  short?: string;
  href?: string;
  why?: string;
  terms?: [string, string][];
}

export const HELP_CATEGORIES: { id: string; title: string; description: string }[] = [
  { id: "getting-started", title: "Getting started", description: "Create your account, verify your email and sign in." },
  { id: "business-gst", title: "Business & GST setup", description: "The guided setup that creates your workspace." },
  { id: "using-books", title: "Using eGhai Books: every screen explained", description: "What each screen is for, why it exists and how to use it: sales, purchases, stock, accounts, GST and reports." },
  { id: "users-roles", title: "Users & roles", description: "Invite your team and control what each person can do." },
  { id: "subscription", title: "Subscription & billing", description: "Free trial, plans and how to subscribe." },
  { id: "your-data", title: "Your data", description: "Take a copy of your books." },
  { id: "troubleshooting", title: "Troubleshooting", description: "Fixes for the most common problems." },
];

export const HELP_GUIDES: HelpGuide[] = [
  // ------------------------------------------------------------------------------------------ Getting started
  {
    id: "create-account",
    category: "getting-started",
    title: "Create your account",
    summary: "Registration takes your name, email, mobile number and a password.",
    steps: [
      "Open the Start Free Trial or Create Your Account button and you will land on the registration page.",
      "Enter your full name, your email address and your mobile number, and choose your country.",
      "Choose a password of at least 10 characters that mixes at least three of: lowercase letters, uppercase letters, numbers and symbols. It must not contain your name or parts of your email address.",
      "Accept the Terms and the Privacy Policy, then submit the form.",
    ],
    notes: ["eGhai Books currently supports businesses in India. Use an email address you can open right now, because the next step is verification."],
  },
  {
    id: "verify-email",
    category: "getting-started",
    title: "Verify your email address",
    summary: "We email you a verification link and a 6-digit code. Either one works.",
    steps: [
      "Open the email from eGhai Books. Check your spam or promotions folder if you cannot see it.",
      "Click the verification link, or enter the 6-digit code on the verification screen.",
      "Once verified you are taken on to the business setup.",
    ],
    notes: [
      "The link and the code are valid for a limited time. If they have expired, ask for a new one with the resend option; sending a new one cancels the earlier ones.",
      "Resending is limited to a short cooldown to protect your account, so wait a moment between attempts.",
    ],
  },
  {
    id: "sign-in",
    category: "getting-started",
    title: "Sign in and out",
    summary: "Use the email and password you registered with.",
    steps: [
      "Go to the Login page and enter your email address and password.",
      "If you have forgotten your password, use the password reset option on the sign-in page and follow the email we send.",
      "When you are done on a shared computer, sign out from your account menu.",
    ],
    notes: ["After several failed sign-in attempts your account is locked for a short time as a safety measure. Wait and try again, or reset your password."],
  },
  // ------------------------------------------------------------------------------------------ Business & GST
  {
    id: "onboarding-overview",
    category: "business-gst",
    title: "What the guided setup asks for",
    summary: "A short sequence of steps creates your business workspace. Your progress is saved, so you can leave and come back.",
    steps: [
      "Business: business and legal name, type of organisation, industry, address, PIN code, optional contact details and PAN, financial year start month, currency, language and time zone.",
      "GST: whether you are registered for GST and, if so, your registration details.",
      "Preferences: whether you sell products, services or both.",
      "Plan: choose a plan and start your free trial.",
      "Review: check what you entered and create your workspace.",
    ],
    notes: [
      "The financial year start defaults to April, the usual Indian financial year.",
      "Your answer on the preferences step is saved with your business details. It does not switch anything on or off.",
    ],
  },
  {
    id: "gst-registration",
    category: "business-gst",
    title: "Enter your GST registration",
    summary: "Record your registration type, GSTIN, state and filing frequency.",
    steps: [
      "On the GST step, say whether your business is registered for GST.",
      "Choose the registration type, for example Regular or Composition.",
      "Enter your 15-character GSTIN, the state, the effective date and your filing frequency (monthly or quarterly under QRMP).",
      "Continue. If the GSTIN does not pass the check you will see which part to correct.",
    ],
    notes: [
      "The GSTIN check looks at the format, the state code and the check digit only. It does not confirm that the registration is active on the GST portal.",
      "You can record more than one GST registration for a business after setup.",
    ],
  },
  {
    id: "workspace-created",
    category: "business-gst",
    title: "What is created for you",
    summary: "Completing setup builds a ready-to-use workspace in one go.",
    steps: [
      "A standard chart of accounts with account groups and default ledgers.",
      "Standard voucher types and units of measure.",
      "Your financial year, based on the start month you chose.",
      "Your company and head-office branch, your GST registration and your free-trial subscription.",
    ],
    notes: ["If something goes wrong while the workspace is being created, nothing half-built is left behind and you can resume from where you stopped."],
  },
  {
    id: "resume-setup",
    category: "business-gst",
    title: "Resume setup later",
    summary: "Closing the browser does not lose your answers.",
    steps: [
      "Sign in again with the same account.",
      "You are taken back to the setup step you were on, with the information you had already saved.",
    ],
  },
  // ------------------------------------------------------------------------------------------ Users & roles
  {
    id: "invite-user",
    category: "users-roles",
    title: "Invite a team member",
    summary: "Invite people by email and choose a role for each.",
    steps: [
      "Open Settings, then Users & Roles, and choose to invite a user.",
      "Enter their email address, optionally their name, and pick a role.",
      "They receive an email with an invitation link that is valid for 7 days.",
      "They sign in or register using the same email address the invitation was sent to, and accept it.",
    ],
    notes: [
      "You can withdraw an invitation before it is accepted.",
      "The number of users you can have depends on your plan. If you reach it, you will be told when you try to invite someone.",
    ],
  },
  {
    id: "standard-roles",
    category: "users-roles",
    title: "Understand the standard roles",
    summary: "Each role is designed for a type of job.",
    steps: [
      "Owner: full access, including billing and account closure. The Owner role cannot be assigned through an invitation.",
      "Administrator: manages the business, users and settings, but not billing.",
      "Accountant: accounting, banking, GST and reports.",
      "Manager: sales and purchase documents, approvals and reports.",
      "Salesperson: sales invoices, credit notes and receipts, without access to financial reports or profit.",
      "Purchase Manager: suppliers, purchase bills, debit notes and supplier payments.",
      "Auditor: read-only access to books, reports and the audit trail.",
    ],
    notes: ["The server enforces roles, not just the screen you see."],
  },
  {
    id: "custom-roles",
    category: "users-roles",
    title: "Create a custom role",
    summary: "Build a role from individual permissions, on plans that include custom roles.",
    steps: [
      "Open Settings, then Users & Roles, and go to Roles.",
      "Choose to create a role, give it a name and description, and tick the permissions it should have.",
      "Save the role, then pick it when you invite someone or change a member's role.",
    ],
    notes: ["Custom roles are part of some plans only. If your plan does not include them you will see a message saying so; compare plans on the pricing page."],
  },
  // ------------------------------------------------------------------------------------------ Subscription
  {
    id: "free-trial",
    category: "subscription",
    title: "How the free trial starts",
    summary: "The trial begins when you finish the guided setup.",
    steps: [
      "Complete the Business, GST and Preferences steps.",
      "On the Plan step, choose the plan you want to try. The trial length is shown there.",
      "Review and create your workspace. Your trial subscription is created with it.",
    ],
    notes: ["No payment is taken on this website, so there is no payment step when you start a trial."],
  },
  {
    id: "plans-and-limits",
    category: "subscription",
    title: "Plans and limits",
    summary: "Each plan sets how many users you can have and how much storage, and which features are included.",
    steps: [
      "Open the pricing page to see the current plans, limits and features, loaded live from our system.",
      "Where a limit is shown as Unlimited, the plan has no cap on it.",
      "Prices marked + GST have GST added at the rate shown.",
    ],
    notes: ["The features listed for each plan are loaded live from our system, so the pricing page always shows what a plan includes."],
  },
  {
    id: "change-plan",
    category: "subscription",
    title: "Subscribe, change plan or ask about billing",
    summary: "Paid plans are arranged with the eGhai team. No payment is taken on this website.",
    steps: [
      "Send us a message from the Contact page and choose the pricing or billing topic.",
      "Tell us your business name, the plan you are interested in and any questions.",
      "The eGhai team arranges and activates your paid plan.",
    ],
    notes: ["Your data is not deleted automatically when a trial ends. What you can do after a trial depends on the state of your subscription; contact us if you are unsure."],
  },
  // ------------------------------------------------------------------------------------------ Your data
  {
    id: "export-data",
    category: "your-data",
    title: "Export your books",
    summary: "Download all your books as a zip of CSV files, whenever you like.",
    steps: [
      "Open Settings, then Data Export.",
      "Choose to download your books. You receive a zip file with your books as CSV files.",
      "Open the CSV files in a spreadsheet, or hand them to your accountant.",
    ],
    notes: [
      "You can still export your data after a subscription has expired.",
      "Reports also export to CSV from their own screens.",
    ],
  },
  // ------------------------------------------------------------------------------------------ Troubleshooting
  {
    id: "no-verification-email",
    category: "troubleshooting",
    title: "I did not receive the verification email",
    summary: "Check the usual places first, then ask for a new one.",
    steps: [
      "Look in your spam, junk and promotions folders.",
      "Check that you typed your email address correctly when you registered.",
      "Use the resend option on the verification screen. Older links and codes stop working when a new one is sent.",
      "If it still does not arrive after a few minutes, contact us.",
    ],
  },
  {
    id: "code-wrong",
    category: "troubleshooting",
    title: "The verification code is not accepted",
    summary: "Codes are time-limited and attempts are limited.",
    steps: [
      "Make sure you are using the newest email; older codes stop working when a new one is sent.",
      "Enter all six digits without spaces.",
      "After too many wrong attempts you will be asked to request a new code. Do that and try again.",
    ],
  },
  {
    id: "gstin-rejected",
    category: "troubleshooting",
    title: "My GSTIN is rejected",
    summary: "The check catches typing mistakes in the format, state code and check digit.",
    steps: [
      "A GSTIN has exactly 15 characters: 2 digits for the state, 10 characters of PAN, 1 entity number, the letter Z and a check character.",
      "Look for letter O instead of zero, or letter I instead of one.",
      "Make sure the registration type you chose matches your registration.",
      "Copy the number from your GST registration certificate rather than retyping it.",
    ],
    notes: ["A GSTIN that passes the check is not confirmed against the GST portal. The check only verifies format, state code and check digit."],
  },
  {
    id: "gstr1-file-rejected",
    category: "troubleshooting",
    title: "The GST portal does not accept my GSTR-1 file",
    summary: "Most rejections come from the data in the file, and the GST Returns screen lists them as issues before you download.",
    steps: [
      "Open GST › GST Returns, choose the same GSTIN and period, and fix every issue marked as an error: items without an HSN / SAC code, and invoice numbers longer than 16 characters or using characters other than letters, digits, / and -.",
      "Make sure you downloaded the file for the right GSTIN and period: the file name shows both.",
      "Post any drafts that belong to the period, then download the file again.",
      "Open the file in the GST Returns Offline Tool: it names the table and the row it cannot read. Send us that message and we will fix the file.",
    ],
    notes: ["eGhai Books prepares the file from your books; it does not file returns. You check every table and file on the GST portal yourself."],
  },
  {
    id: "limit-or-plan",
    category: "troubleshooting",
    title: "I see a limit or plan message",
    summary: "Your plan decides how many users you can have and which features are on.",
    steps: [
      "If you are told a limit has been reached, you have used all the users or storage your plan allows.",
      "If you are told a feature is not included, your plan does not include it. Compare plans on the pricing page.",
      "Contact us if you believe the limit or feature should be different.",
    ],
  },
  {
    id: "invitation-problem",
    category: "troubleshooting",
    title: "An invitation link does not work",
    summary: "Invitations expire, can be withdrawn, and are tied to one email address.",
    steps: [
      "Check that you are signed in with the email address the invitation was sent to; an invitation for a different address will not be accepted.",
      "Invitations are valid for a limited time. Ask the business owner or administrator to send a new one.",
      "If you were already added to the business, you do not need to accept the invitation again.",
    ],
  },
  // ------------------------------------------------------------------------------------------ every screen (from lib/moduleHelp.ts)
  ...Object.entries(MODULE_HELP)
    .filter(([key]) => key !== "help-guide" && key !== "support")
    .sort(([, a], [, b]) => HELP_GROUP_ORDER.indexOf(a.group) - HELP_GROUP_ORDER.indexOf(b.group))
    .map(([key, h]): HelpGuide => ({
      id: `screen-${key}`, category: "using-books", title: `${h.group} › ${h.title}`, summary: h.what, steps: h.how,
      group: h.group, short: h.title, href: ALL_ITEMS.find((i) => i.key === key)?.href, why: h.why, terms: h.terms,
    })),
];

export const guideById = (id: string) => HELP_GUIDES.find((g) => g.id === id);
export const categoryById = (id: string) => HELP_CATEGORIES.find((c) => c.id === id);

/** The guide's name in menus: screen guides drop the "Group ›" prefix, which their menu heading already shows. */
export const navTitle = (g: HelpGuide) => g.short ?? g.title;

/** Guides people look for most, shown on the help home page. */
export const POPULAR_GUIDES = ["create-account", "gst-registration", "screen-gst-returns", "screen-invoices", "invite-user", "export-data"];
