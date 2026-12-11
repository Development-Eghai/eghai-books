import { Briefcase, Cctv, Cpu, Factory, Store, Truck, Warehouse, type LucideIcon } from "lucide-react";

export interface IndustryHelp { title: string; text: string }

export interface Industry {
  slug: string;
  name: string;
  icon: LucideIcon;
  /** One line for cards and metadata. */
  summary: string;
  tagline: string;
  whoFor: string[];
  painPoints: { title: string; text: string }[];
  help: IndustryHelp[];
  /** A plain statement of what eGhai Books does not do that this kind of business may expect. */
  limit: string;
}

export const INDUSTRIES: Industry[] = [
  {
    slug: "retail",
    name: "Retail",
    icon: Store,
    summary: "Counter billing, GST and books for shops and stores of any size.",
    tagline: "Bill at the counter and keep the books straight.",
    whoFor: [
      "Single-outlet shops and retailers who sell goods to walk-in customers every day and need correct GST invoices, cash and bank entries, and books their accountant can rely on.",
    ],
    painPoints: [
      { title: "Billing mistakes at a busy counter", text: "Hand-written or spreadsheet bills lead to wrong tax, missing numbers and queues." },
      { title: "Tax on every line", text: "Items carry different GST rates, and getting CGST, SGST or IGST wrong means corrections later." },
      { title: "Cash and bank not in step with the books", text: "Daily takings, expenses and bank entries are noted in different places and put together at month-end." },
      { title: "Staff with too much access", text: "Cashiers and floor staff should not see profit, supplier rates or accounting settings." },
    ],
    help: [
      { title: "GST tax invoices and bills of supply", text: "Create invoices with CGST and SGST or IGST worked out on each line from the place of supply, then print them or save them as PDF." },
      { title: "Products with HSN and GST rate", text: "Keep your items with their HSN or SAC code and GST rate, so each line is taxed from the item." },
      { title: "Receipts and expenses", text: "Record what customers pay, and expenses paid from cash or bank, so your day book and bank ledger stay current." },
      { title: "Role-based staff access", text: "Give salespeople, managers and accountants only the access their job needs." },
      { title: "Day book and reports", text: "See every entry in date order, and get your trial balance, profit and loss and balance sheet when you need them." },
    ],
    limit: "eGhai Books scans barcodes into bills but does not print barcode labels or track batches. It covers billing, stock quantities, GST and your books.",
  },
  {
    slug: "wholesale",
    name: "Wholesale",
    icon: Warehouse,
    summary: "Credit customers, purchase bills and GST for wholesalers and traders.",
    tagline: "Credit customers and supplier bills, kept in order.",
    whoFor: [
      "Wholesalers and traders who buy in volume, sell on credit to business customers and need clean purchase and sales records for GST.",
    ],
    painPoints: [
      { title: "Money stuck with customers", text: "Credit sales are tracked in notebooks, so overdue payments are noticed late." },
      { title: "Supplier bills and input tax credit", text: "Matching purchase bills to the tax you can claim is slow when records are scattered." },
      { title: "Large item lists and rate changes", text: "Hundreds of items with different rates are hard to manage in spreadsheets." },
      { title: "Supplier dues in notebooks", text: "Payments to suppliers are late or made twice when nobody has a single list of what is owed." },
    ],
    help: [
      { title: "Receivables ageing", text: "See which customers owe you and for how long, with receipts applied to the invoices they settle." },
      { title: "Purchase bills with input tax", text: "Record supplier bills with the GST you paid tracked as input tax, and apply supplier payments to the bills they settle." },
      { title: "Payables ageing", text: "See what you owe each supplier and how overdue it is." },
      { title: "GSTR-1 and GSTR-3B from your books", text: "A GSTR-1 file to upload on the GST portal and the GSTR-3B figures, plus the GST and HSN summaries. You check and file them yourself." },
      { title: "Multiple GST registrations", text: "Record more than one GST registration for your business." },
    ],
    limit: "eGhai Books does not manage warehouses, and it has no sales orders or purchase orders. It covers invoices, purchase bills, receipts, payments, GST and your books.",
  },
  {
    slug: "distribution",
    name: "Distribution",
    icon: Truck,
    summary: "Many users, clear roles and an audit trail, with sales, purchase and GST books.",
    tagline: "Many people, one set of books, and a record of who did what.",
    whoFor: [
      "Distributors and stockists who sell to dealers and buy from suppliers, and need several team members working in the same books with different levels of access.",
    ],
    painPoints: [
      { title: "Many people, one set of books", text: "Sales, purchase and accounts staff all need access, but not to everything." },
      { title: "Receivables and payables at scale", text: "High invoice volumes make follow-up on dues a full-time job." },
      { title: "Corrections that rewrite history", text: "When a posted entry can be edited or deleted, the books can no longer be trusted." },
      { title: "Audit questions months later", text: "When something looks wrong, there is no reliable record of who changed what." },
    ],
    help: [
      { title: "Roles for sales, purchase and accounts", text: "Standard roles such as Salesperson, Purchase Manager, Accountant and Auditor, plus custom roles on plans that include them." },
      { title: "Tamper-evident audit trail", text: "Important actions are recorded in a trail designed to reveal tampering." },
      { title: "Cancel by reversal", text: "Posted entries are never edited or deleted. A mistake is cancelled by a reversing entry." },
      { title: "Receivables and payables ageing", text: "See who owes you and whom you owe, grouped by how overdue it is." },
      { title: "Sales and purchase registers", text: "List every sales and purchase document for a period, with tax columns." },
    ],
    limit: "eGhai Books does not track godowns or deliveries, and each business workspace keeps the books of one company. It covers sales, purchase, GST and books for a team.",
  },
  {
    slug: "electronics",
    name: "Electronics",
    icon: Cpu,
    summary: "GST billing, a product list and books for electronics and appliance sellers.",
    tagline: "Accurate GST invoices for fast-moving, high-value goods.",
    whoFor: [
      "Sellers of electronics, appliances and IT hardware who raise GST invoices all day and want the tax, the receipts and the books to agree.",
    ],
    painPoints: [
      { title: "Frequent price and tax-rate changes", text: "Rates change often and need to be applied correctly on every bill." },
      { title: "Returns and exchanges", text: "Customers bring goods back, and the invoice has to be corrected properly." },
      { title: "Mixed goods and accessories", text: "Hundreds of low-cost accessories sit alongside high-value products." },
      { title: "Business and consumer buyers", text: "Some bills carry the customer's GSTIN and others do not, and GST returns treat them differently." },
    ],
    help: [
      { title: "GST invoices and bills of supply", text: "Tax invoices with GST on every line, worked out from the place of supply." },
      { title: "Products with HSN and GST rate", text: "Keep each item with its HSN code and GST rate and change it when the rate changes." },
      { title: "Credit notes", text: "Record returns and corrections against the invoice they relate to." },
      { title: "B2B and B2C split", text: "See business and consumer sales separately in your GST reports." },
      { title: "Business and GST setup", text: "Capture business details, PAN and GST registrations with a GSTIN format and checksum check during setup." },
    ],
    limit: "eGhai Books does not record serial numbers or warranty.",
  },
  {
    slug: "cctv-security",
    name: "CCTV and security solutions",
    icon: Cctv,
    summary: "Goods and installation on one GST invoice, with receivables and books for dealers and installers.",
    tagline: "Equipment and installation on one invoice, with the right GST on each line.",
    whoFor: [
      "CCTV and security-system dealers, integrators and installers who sell cameras, recorders and accessories, often together with installation work, and who need clear invoices and clear dues.",
    ],
    painPoints: [
      { title: "Products and services on one bill", text: "Equipment, cabling and installation charges all appear together with different tax treatment." },
      { title: "Advance and balance payments", text: "Customers pay an advance and the balance after installation, and it is hard to see what is still due." },
      { title: "Credit customers and project dues", text: "Money owed by businesses and institutions is chased from memory and notes." },
      { title: "Technicians and staff with the right access", text: "Sales, accounts and site staff need different levels of access to the books." },
    ],
    help: [
      { title: "Invoices for goods and services", text: "Bill equipment and installation together, each line with its own HSN or SAC code and GST rate." },
      { title: "Receipts against invoices", text: "Record advances and balance payments and apply them to the invoices they settle." },
      { title: "Receivables ageing", text: "See which customers owe you and for how long." },
      { title: "Credit notes", text: "Record returns and corrections against an earlier invoice." },
      { title: "Staff roles and an audit trail", text: "Give sales and accounts staff the right access, with a tamper-evident record of changes." },
    ],
    limit: "eGhai Books does not record serial numbers or warranty.",
  },
  {
    slug: "manufacturing",
    name: "Manufacturing",
    icon: Factory,
    summary: "Purchase bills, GST invoices and books for small manufacturers.",
    tagline: "Keep purchase, sales, GST and the books in agreement.",
    whoFor: [
      "Small and mid-sized manufacturers who buy raw material and sell finished goods to dealers or businesses, and need purchase bills, sales invoices and accounts to agree with each other.",
    ],
    painPoints: [
      { title: "Supplier bills in scattered places", text: "Bills for raw material and services sit in files and chats, so dues are hard to see." },
      { title: "Tax on inputs", text: "Input tax credit on purchases is claimed from scattered bills." },
      { title: "Who recorded what", text: "Purchase, sales and accounts staff all touch the books and nobody can trace a change." },
      { title: "Month-end books assembled by hand", text: "Profit and loss and the balance sheet are put together from separate sheets." },
    ],
    help: [
      { title: "Purchase bills with input tax", text: "Record supplier bills with the GST you paid tracked as input tax." },
      { title: "Debit notes and supplier payments", text: "Record returns to suppliers and payments applied to the bills they settle." },
      { title: "GST invoices", text: "Raise tax invoices for what you sell, with GST on every line." },
      { title: "Roles for purchase, sales and accounts", text: "Separate roles for purchase, sales and accounts staff, with custom roles on plans that include them." },
      { title: "Financial statements", text: "Trial balance, profit and loss and balance sheet from the entries you have posted." },
    ],
    limit: "eGhai Books does not do manufacturing, bills of material or job costing. It covers purchase, sales, GST and your books.",
  },
  {
    slug: "service-providers",
    name: "Service providers",
    icon: Briefcase,
    summary: "Invoicing, GST and simple books for consultants, agencies and professional firms.",
    tagline: "Invoice for your time and expertise, and keep the books tidy.",
    whoFor: [
      "Consultants, agencies, IT and professional-services firms and other businesses that sell services rather than goods, and want straightforward invoicing, GST and reporting.",
    ],
    painPoints: [
      { title: "Invoices built in word processors", text: "Numbering, tax and follow-up are manual, so errors and delays creep in." },
      { title: "Unclear receivables", text: "It is not obvious which clients have paid and which are overdue." },
      { title: "Mixed tax situations", text: "Some clients are in your state, others are not, and the tax treatment differs." },
      { title: "A small team sharing one login", text: "Partners, staff and the external accountant all need appropriate access." },
    ],
    help: [
      { title: "GST invoices for services", text: "Raise tax invoices with SAC codes, with CGST and SGST or IGST chosen from the place of supply." },
      { title: "Receipts and receivables ageing", text: "Record what clients pay and see who is overdue." },
      { title: "Team access with roles", text: "Invite partners, staff and your accountant with suitable roles, including a read-only Auditor role." },
      { title: "Profit and loss and balance sheet", text: "See how the business is doing from the books." },
    ],
    limit: "eGhai Books does not create recurring invoices. Each invoice is raised when you create it (or converted from a quotation).",
  },
];

export function getIndustry(slug: string): Industry | undefined {
  return INDUSTRIES.find((i) => i.slug === slug);
}
