import {
  BookOpen, Boxes, Calculator, ChartColumn, Download, Receipt, ShieldCheck, ShoppingCart, type LucideIcon,
} from "lucide-react";

export interface Capability { title: string; description: string }

export interface FeatureSection {
  id: string;
  title: string;
  icon: LucideIcon;
  /** One line for the home page overview cards. */
  summary: string;
  intro: string;
  items: Capability[];
  /** Plain statement of a limit, shown under the list. */
  note?: string;
}

/**
 * The single source of truth for what eGhai Books does. Every item here exists in the product today; anything that does
 * not exist is either left out or stated plainly as a limit (see DOES_NOT).
 */
export const FEATURE_SECTIONS: FeatureSection[] = [
  {
    id: "accounting",
    title: "Accounting",
    icon: BookOpen,
    summary: "Double-entry books on the standard Indian account groups, with ledgers, vouchers, bank accounts and financial years.",
    intro: "A proper double-entry foundation for your books. Once an entry is posted it is never edited or deleted.",
    items: [
      { title: "Chart of accounts", description: "The standard Indian account groups come ready. Add your own groups and ledgers, with opening balances." },
      { title: "Double-entry vouchers", description: "Journal, contra and expense vouchers. Every entry is double-entry, so debits always equal credits." },
      { title: "Bank accounts and reconciliation", description: "Keep bank accounts as ledgers and tick off your own entries against your bank statement. It is a manual checklist over your own entries." },
      { title: "Financial years", description: "Work in a financial year, close it when it is done, and reopen it if you need to." },
      { title: "Numbering series", description: "Configure the number series for your documents. Numbers have no gaps and stay within the length GST allows." },
      { title: "Cancel by reversal", description: "Posted entries are never edited or deleted. A mistake is cancelled by a reversing entry, so your books keep a complete history." },
    ],
    note: "Each business workspace keeps the books of one company. eGhai Books does not connect to your bank or import bank statements.",
  },
  {
    id: "sales",
    title: "Sales & billing",
    icon: Receipt,
    summary: "GST tax invoices and bills of supply, credit notes, customer receipts and receivables ageing.",
    intro: "Raise GST invoices, record what customers pay, and see who owes you.",
    items: [
      { title: "Customers, products and services", description: "Keep your customers, and your products and services with an HSN or SAC code and a GST rate." },
      { title: "GST tax invoices and bills of supply", description: "CGST and SGST, IGST or UTGST is applied by place of supply. GST is rounded per line, with a round-off line and the amount in words." },
      { title: "Credit notes", description: "Record returns and corrections against an earlier invoice." },
      { title: "Quotations", description: "Send customers a numbered price offer with GST worked out, mark it accepted or declined, and convert it to an invoice in one click." },
      { title: "Receipts against invoices", description: "Record customer payments and apply them to the invoices they settle." },
      { title: "Receivables ageing and sales register", description: "See who owes you and for how long, and list every sales document for a period." },
      { title: "Print or save as PDF", description: "Open any invoice in a print view, then print it or save it as a PDF from your browser." },
    ],
    note: "eGhai Books does not email or message invoices to your customers, and it does not manage sales orders or delivery notes.",
  },
  {
    id: "purchase",
    title: "Purchase",
    icon: ShoppingCart,
    summary: "Suppliers, purchase bills with input tax, debit notes, supplier payments and payables ageing.",
    intro: "Record what you buy and what you owe.",
    items: [
      { title: "Suppliers", description: "Keep your suppliers with their GSTIN and see what you owe each one." },
      { title: "Purchase bills with input tax", description: "Record supplier bills with the GST you pay, tracked as input tax." },
      { title: "Debit notes", description: "Record returns and corrections against a supplier bill." },
      { title: "Supplier payments", description: "Record payments to suppliers and apply them to the bills they settle." },
      { title: "Payables ageing and purchase register", description: "See what you owe and for how long, and list every purchase document for a period." },
    ],
    note: "eGhai Books does not manage purchase orders.",
  },
  {
    id: "gst",
    title: "GST",
    icon: Calculator,
    summary: "GST registrations, tax on every document, and GSTR-1 and GSTR-3B prepared from your books.",
    intro: "Registrations, tax on every document, and your returns prepared from the books, ready for you to check and file.",
    items: [
      { title: "GST registrations", description: "Record one or more GST registrations for your business, with the registration type, state and filing frequency." },
      { title: "GSTIN format and checksum check", description: "Each GSTIN is checked for format, state code and check digit. This does not confirm the registration is active on the GST portal." },
      { title: "GSTR-1 file for the portal", description: "B2B, B2C large and small, credit notes, HSN summary and documents issued, built from your posted invoices and downloaded as a JSON file to upload on the GST portal." },
      { title: "GSTR-3B figures", description: "The figure for each box (outward supplies, inter-State supplies to unregistered buyers, input tax credit, exempt purchases) to compare with the portal." },
      { title: "GST summary", description: "Output tax against input tax, by tax head, for any period." },
      { title: "HSN summary", description: "Quantity, value and tax by HSN or SAC code." },
      { title: "B2B and B2C split, and registers", description: "Separate business and consumer sales, and review sales and purchase registers with tax columns." },
    ],
    note: "eGhai Books prepares GSTR-1 and GSTR-3B from your books; you check them and file on the GST portal. It does not file GST returns, generate e-invoices or e-way bills, handle reverse charge, exports or SEZ supplies, cess or TCS/TDS, and it does not check that a GST rate or HSN code you choose is correct.",
  },
  {
    id: "stock",
    title: "Stock",
    icon: Boxes,
    summary: "Stock quantities and value of every product, moved by your bills, invoices and returns.",
    intro: "Stock follows the documents you post, so there is nothing extra to keep in step.",
    items: [
      { title: "Automatic stock movement", description: "Purchase bills and goods returned by customers add stock; sales invoices and goods returned to suppliers reduce it. Cancelling a document puts the stock back." },
      { title: "Opening stock and adjustments", description: "Enter the stock you already hold, and record damage, loss or stock-count differences." },
      { title: "Stock summary and item ledger", description: "Quantity, average cost and value of every product on any date, every movement of an item, and low-stock alerts at your reorder level." },
      { title: "Barcode scanning", description: "Save a barcode on each product, then scan into invoices and bills with any USB or Bluetooth scanner. No driver or POS connection needed." },
      { title: "Closing stock in your accounts", description: "Opening and closing stock, at weighted average cost before GST, are carried into profit and loss and the balance sheet." },
    ],
    note: "One stock location per business. There are no warehouses or godowns, batches, expiry dates, serial numbers or barcode labels.",
  },
  {
    id: "reports",
    title: "Reports",
    icon: ChartColumn,
    summary: "Trial balance, profit and loss, balance sheet, day book, ledger statements and ageing, with CSV export.",
    intro: "Every report is produced from the entries you have posted.",
    items: [
      { title: "Trial balance, profit & loss and balance sheet", description: "The core financial statements for any period." },
      { title: "Day book and ledger statements", description: "Every entry in date order, and the full statement of any ledger." },
      { title: "Receivables and payables ageing", description: "Who owes you and whom you owe, grouped by how overdue it is." },
      { title: "Sales and purchase registers", description: "Lists of documents for a period, with tax columns." },
      { title: "Export to CSV", description: "Reports export to CSV so you can open them in a spreadsheet or hand them to your accountant." },
    ],
  },
  {
    id: "team",
    title: "Team & security",
    icon: ShieldCheck,
    summary: "Roles for your team, two-factor authentication, a tamper-evident audit trail and strict separation of each business's data.",
    intro: "Work as a team with the right level of access. Each business's data is kept apart from every other business.",
    items: [
      { title: "Users and roles", description: "Invite people by email with a role: Owner, Administrator, Accountant, Manager, Salesperson, Purchase Manager or Auditor. Invitations expire and can be withdrawn." },
      { title: "Custom roles", description: "Build roles from individual permissions, on plans that include custom roles." },
      { title: "Permissions enforced by the server", description: "Hiding a screen is only a convenience. The server enforces what each person can do." },
      { title: "Two-factor authentication", description: "Add a second step to sign-in with an authenticator app." },
      { title: "Tamper-evident audit trail", description: "Important actions are recorded in a trail built so that any alteration can be detected." },
      { title: "Strict separation of each business's data", description: "Tenant isolation is enforced by the database as well as the application." },
      { title: "Email-verified accounts and protected sign-in", description: "Accounts are verified by email, and an account is temporarily locked after repeated failed sign-ins." },
      { title: "Cloud access from any browser", description: "Sign in from a desktop, tablet or mobile browser. Nothing to install." },
    ],
    note: "We do not claim any security certification. Our approach is described in plain terms on the FAQ and Data Protection pages.",
  },
  {
    id: "data",
    title: "Your data",
    icon: Download,
    summary: "Export all your books as CSV files whenever you like, even after a subscription expires.",
    intro: "Your books are yours. Take a complete copy whenever you want.",
    items: [
      { title: "Full export of your books", description: "Download all your books as a zip of CSV files, at any time." },
      { title: "Export after a subscription expires", description: "You can still export your data when a subscription has expired." },
      { title: "Report exports", description: "Reports export to CSV." },
      { title: "Your records belong to your business", description: "The business records you enter belong to your business. eGhai does not sell them." },
    ],
  },
];

/** What eGhai Books does, in one line each (home page and FAQ). */
export const DOES: string[] = [
  "Double-entry accounting: chart of accounts, journal, contra and expense vouchers, day book, ledgers and financial years",
  "GST tax invoices and bills of supply, credit notes and customer receipts",
  "Purchase bills with input tax, debit notes and supplier payments",
  "Stock quantities and value of your products, with opening stock, adjustments and low-stock alerts",
  "Trial balance, profit and loss, balance sheet, and receivables and payables ageing",
  "GSTR-1 file for the portal and GSTR-3B figures, prepared from your books",
  "GST summary, HSN summary and registers",
  "Bank accounts with manual reconciliation",
  "Team access with roles, two-factor authentication and a tamper-evident audit trail",
  "Export of all your books as CSV files, at any time",
];

/** Plain limits, in the present tense (home page and FAQ). */
export const DOES_NOT: string[] = [
  "Keep stock in warehouses or godowns, or track batches, expiry dates or serial numbers, or print barcode labels",
  "File GST returns, or generate e-invoices or e-way bills",
  "Handle reverse charge, exports and SEZ supplies, cess or TCS/TDS",
  "Check that a GST rate or HSN code you choose is correct",
  "Connect to your bank or import bank statements",
  "Create sales orders, purchase orders or delivery notes",
  "Run payroll, or manage several companies or branches in one workspace",
  "Take payment online: paid plans are arranged with the eGhai team",
];
