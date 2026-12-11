export interface FaqItem {
  id: string;
  q: string;
  /** Plain-text paragraphs. The same text feeds the FAQPage JSON-LD, so keep it free of markup. */
  a: string[];
  /** Optional follow-up link rendered under the answer (not part of the structured data). */
  link?: { href: string; label: string };
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    id: "what-is-eghai-books",
    q: "What is eGhai Books?",
    a: [
      "eGhai Books is cloud accounting, bookkeeping and GST-billing software for Indian businesses, built by eGhai | ஈகை. You open it in a web browser and keep your double-entry books, raise GST invoices, record purchase bills and read your reports in one workspace.",
      "It is a focused accounting product with basic stock keeping. It is not a warehouse management system, a GST return filing service or a payment gateway.",
    ],
    link: { href: "/features", label: "See every feature" },
  },
  {
    id: "who-is-it-for",
    q: "Who is eGhai Books for?",
    a: [
      "Small and mid-sized Indian businesses that need to keep books, manage GST and bill customers: retailers, wholesalers, distributors, electronics and CCTV and security dealers, manufacturers and service providers. It is also meant for the accountants and staff who work alongside them.",
    ],
    link: { href: "/industries", label: "Browse industries" },
  },
  {
    id: "what-it-does",
    q: "What does eGhai Books do?",
    a: [
      "Accounting: a chart of accounts on the standard Indian groups, ledgers with opening balances, journal, contra and expense vouchers, a day book, ledger statements, bank accounts with manual reconciliation, financial years you can close and reopen, and numbering series without gaps. Posted entries are never edited or deleted; a mistake is cancelled by a reversing entry.",
      "Sales and purchase: customers, suppliers, and products and services with an HSN or SAC code and GST rate. GST tax invoices and bills of supply, credit notes, receipts applied to invoices, purchase bills with input tax, debit notes and supplier payments, with receivables and payables ageing and sales and purchase registers.",
      "GST and reports: GST registrations, GSTR-1 (as a JSON file to upload on the GST portal) and GSTR-3B figures prepared from your books, a GST summary of output and input tax by head, an HSN summary, plus trial balance, profit and loss and balance sheet.",
      "Team and data: users with roles, two-factor authentication, a tamper-evident audit trail, and export of all your books as CSV files at any time.",
    ],
    link: { href: "/features", label: "Features in detail" },
  },
  {
    id: "what-it-does-not",
    q: "What does eGhai Books not do?",
    a: [
      "eGhai Books keeps stock quantities and value for your products, but it has no warehouses or godowns, batches, expiry dates, serial numbers or barcode label printing. It does not file GST returns, and it does not generate e-invoices or e-way bills. It does not handle reverse charge, exports and SEZ supplies, cess or TCS/TDS, and it does not check that a GST rate or HSN code you choose is correct.",
      "It does not connect to your bank or import bank statements, and it has no sales orders, purchase orders or delivery notes. It does not run payroll or manage several companies or branches in one workspace. It does not take payment online: paid plans are arranged with the eGhai team.",
    ],
  },
  {
    id: "gst-support",
    q: "How does eGhai Books support GST?",
    a: [
      "You record one or more GST registrations, and each GSTIN is checked for format, state code and check digit. Invoices and bills carry CGST and SGST, IGST or UTGST according to the place of supply, with GST rounded per line.",
      "GST Returns prepares GSTR-1 (with a JSON file to upload on the portal) and the GSTR-3B figures from your posted documents. The GST summary, HSN summary and registers show output tax, input tax and the net by tax head.",
    ],
    link: { href: "/features#gst", label: "GST features in detail" },
  },
  {
    id: "gst-filing",
    q: "Does eGhai Books file GST returns or generate e-invoices?",
    a: [
      "No. eGhai Books does not file GST returns, and it does not generate e-invoices or e-way bills. It prepares GSTR-1 as a JSON file you upload on the GST portal yourself, and the GSTR-3B figures to compare box by box; you or your accountant check them and file on the portal. Nil-rated and exempt sales, exports, reverse charge and cess are not in the file and are entered on the portal.",
    ],
  },
  {
    id: "gstin-check",
    q: "How is my GSTIN checked?",
    a: [
      "When you enter a GSTIN, eGhai Books checks its format, the state code and the check digit. This catches typing mistakes and impossible numbers.",
      "It is a format and checksum check only. It does not look the number up with the government and does not confirm that the registration is active on the GST portal.",
    ],
  },
  {
    id: "stock-and-barcodes",
    q: "Does it manage stock or work with barcode scanners?",
    a: [
      "It keeps basic stock. The quantity of each product goes up with purchase bills, opening stock and goods returned by customers, and down with sales invoices and goods returned to suppliers. You can record damage, loss or stock-count differences as stock adjustments, see a stock summary valued at weighted average cost with low-stock alerts, and closing stock is carried into your profit and loss and balance sheet.",
      "It works with any USB or Bluetooth barcode scanner, with no driver or special connection: save each product's barcode once, then scan into an invoice or bill to add the item, and scan again to add one more. Stock goes down when the invoice is posted.",
      "It does not have warehouses or godowns, batches or expiry dates, serial numbers, or barcode label printing.",
    ],
  },
  {
    id: "invoice-pdf",
    q: "Can I print invoices or send them to customers?",
    a: [
      "You can open any invoice in a print view and print it or save it as a PDF from your browser. eGhai Books does not generate PDFs on the server, and it does not email or message invoices to your customers.",
    ],
  },
  {
    id: "bank-reconciliation",
    q: "Does it connect to my bank?",
    a: [
      "No. Bank reconciliation in eGhai Books is a manual checklist: you tick off your own entries against your bank statement. There is no bank connection and no statement import.",
    ],
  },
  {
    id: "multi-user",
    q: "Can my team use it together?",
    a: [
      "Yes. You can invite team members by email and assign each a role: Administrator, Accountant, Manager, Salesperson, Purchase Manager or Auditor. On plans that include custom roles, you can build your own from individual permissions.",
      "The number of users depends on your plan. Access rules are enforced by the server, so hiding a screen in the interface is never the only protection.",
    ],
    link: { href: "/pricing", label: "Plan limits" },
  },
  {
    id: "data-ownership",
    q: "Who owns my data, and can I export it?",
    a: [
      "The business records you enter belong to your business. eGhai does not sell them.",
      "You can export all your books as a zip of CSV files at any time, including after a subscription has expired, and reports export to CSV.",
    ],
    link: { href: "/data-protection", label: "Data protection" },
  },
  {
    id: "security",
    q: "How is my data protected?",
    a: [
      "Connections to eGhai Books use HTTPS. Access is role-based, and the server enforces permissions. You can turn on two-factor authentication. Each business's data is kept strictly separate from every other business, and the separation is enforced in the database as well as in the application. Important actions are recorded in a tamper-evident audit trail.",
      "We do not claim any security or compliance certification. Our approach and its limits are described on our data protection page.",
    ],
    link: { href: "/data-protection", label: "Read how we protect data" },
  },
  {
    id: "free-trial",
    q: "How does the free trial work?",
    a: [
      "Create an account, verify your email, complete the guided business and GST setup, and your free trial starts when your workspace is created. The length of the trial and the limits that apply are shown on the pricing page, which is loaded live from our system.",
      "No payment is taken on this website, so there is no payment step when you start a trial.",
    ],
    link: { href: "/register", label: "Start Free Trial" },
  },
  {
    id: "pricing-billing",
    q: "How much does it cost, and how do I subscribe?",
    a: [
      "Plans, prices, limits and GST treatment are shown on the pricing page and come directly from our system, so what you see there is current. Where a price is shown without GST, GST is added.",
      "Paid plans are arranged with the eGhai team: contact us to subscribe. eGhai Books does not take online payment, and no payment is taken on this website.",
    ],
    link: { href: "/contact?topic=pricing", label: "Contact us to subscribe" },
  },
  {
    id: "devices",
    q: "Which devices and browsers can I use?",
    a: [
      "eGhai Books runs in a modern web browser, so you can open it on a desktop, tablet or phone. There is nothing to install for the web application itself.",
    ],
  },
  {
    id: "multiple-companies",
    q: "Can I manage more than one company or branch?",
    a: [
      "Each business workspace keeps the books of one company. eGhai Books does not manage several companies or branches in one workspace. Multiple GST registrations can be recorded for a business.",
    ],
  },
  {
    id: "support",
    q: "How do I get support?",
    a: [
      "Start with the help centre, which explains registration, verification, business and GST setup, inviting users and roles. If you need more, send us a message through the contact form and we will reply by email.",
    ],
    link: { href: "/help", label: "Visit the help centre" },
  },
];

export function faqById(ids: string[]): FaqItem[] {
  return ids.map((id) => FAQ_ITEMS.find((f) => f.id === id)).filter((f): f is FaqItem => Boolean(f));
}
