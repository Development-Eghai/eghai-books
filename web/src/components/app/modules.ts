/**
 * Single registry of every screen in the client application. The sidebar, the command palette and the dashboard quick
 * actions all read from here, so a module is described exactly once. Every entry is a real, working page: a module that
 * does not exist is not listed.
 *
 * `permission` is COSMETIC (used to hide menu entries). The server enforces every permission.
 */
import {
  BadgeIndianRupee, BarChart3, BookOpen, Boxes, Building2, Calculator, CircleHelp, ClipboardList, CreditCard, Download, FileMinus, FilePlus, FileJson, FileSpreadsheet, FileText, FolderTree, GitBranch, History, KeyRound, Landmark, LayoutDashboard, Library, LifeBuoy, Package, Percent, PieChart, Plug, Receipt, ReceiptText, ScrollText, SlidersHorizontal, Store, Trash2, TrendingUp, Truck, UserCog, Users, Wallet, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
  /** @deprecated always "live"; kept optional only until the last reader of it is removed. */
  status?: string;
  /** Cosmetic visibility check, e.g. "customer:view". Omitted = every member sees it. */
  permission?: string;
  /** One line shown in the command palette. */
  summary: string;
  /** Extra words the command palette should match. */
  keywords?: string[];
}

export interface NavGroup {
  key: string;
  label: string;
  items: NavItem[];
}

export const DASHBOARD_ITEM: NavItem = {
  key: "dashboard", label: "Dashboard", href: "/app", icon: LayoutDashboard, permission: "dashboard:view",
  summary: "Your business at a glance: sales, purchases, cash, receivables and setup progress.", keywords: ["home", "overview"],
};

const item = (i: NavItem): NavItem => i;

export const NAV_GROUPS: NavGroup[] = [
  {
    key: "business", label: "Business",
    items: [
      item({ key: "customers", label: "Customers", href: "/app/customers", icon: Users, permission: "customer:view",
        summary: "Customer master with GSTIN, credit terms and balances.", keywords: ["clients", "debtors", "parties"] }),
      item({ key: "suppliers", label: "Suppliers", href: "/app/suppliers", icon: Truck, permission: "supplier:view",
        summary: "Supplier master with GSTIN and what you owe each one.", keywords: ["vendors", "creditors", "parties"] }),
      item({ key: "companies", label: "Companies", href: "/app/companies", icon: Building2, permission: "company:view",
        summary: "The company this business keeps books for.", keywords: ["company", "organisation"] }),
      item({ key: "branches", label: "Branches", href: "/app/branches", icon: GitBranch, permission: "company:view",
        summary: "Branches and head office.", keywords: ["branch", "head office", "location"] }),
    ],
  },
  {
    key: "inventory", label: "Inventory",
    items: [
      item({ key: "products", label: "Products & Services", href: "/app/inventory/products", icon: Package, permission: "product:view",
        summary: "Items you sell or buy, with HSN / SAC, GST rate and stock on hand.", keywords: ["items", "sku", "goods", "services", "hsn"] }),
      item({ key: "stock-groups", label: "Stock Groups", href: "/app/inventory/groups", icon: FolderTree, permission: "product:view",
        summary: "Group your products (e.g. Electronics › Mobiles) for group-wise stock totals.", keywords: ["stock group", "category", "item group", "tally"] }),
      item({ key: "stock", label: "Stock Summary", href: "/app/inventory/stock", icon: Boxes, permission: "report_stock:view",
        summary: "Quantity and value of every product, with low-stock alerts.", keywords: ["inventory", "stock in hand", "closing stock", "valuation", "reorder"] }),
      item({ key: "stock-adjustments", label: "Stock Adjustments", href: "/app/inventory/adjustments", icon: ClipboardList, permission: "stock:view",
        summary: "Opening stock, damage, loss and stock-count corrections.", keywords: ["opening stock", "damage", "physical stock", "stock count"] }),
    ],
  },
  {
    key: "sales", label: "Sales",
    items: [
      item({ key: "quotations", label: "Quotations", href: "/app/sales/quotations", icon: ScrollText, permission: "quotation:view",
        summary: "Price offers to customers, converted to invoices when they agree.", keywords: ["quotation", "estimate", "quote", "proforma", "price offer"] }),
      item({ key: "invoices", label: "Invoices", href: "/app/sales/invoices", icon: ReceiptText, permission: "sales_invoice:view",
        summary: "GST sales invoices and bills of supply.", keywords: ["sales invoice", "tax invoice", "billing", "bill"] }),
      item({ key: "credit-notes", label: "Credit Notes", href: "/app/sales/credit-notes", icon: FileMinus, permission: "credit_note:view",
        summary: "Credit notes for returns and corrections to invoices.", keywords: ["sales return", "credit note"] }),
      item({ key: "receipts", label: "Receipts", href: "/app/sales/receipts", icon: Receipt, permission: "receipt:view",
        summary: "Money received from customers, applied to invoices.", keywords: ["collection", "payment received"] }),
    ],
  },
  {
    key: "purchase", label: "Purchase",
    items: [
      item({ key: "purchase-bills", label: "Purchase Bills", href: "/app/purchase/bills", icon: FilePlus, permission: "purchase_bill:view",
        summary: "Bills from suppliers, with input tax.", keywords: ["bill", "purchase invoice"] }),
      item({ key: "debit-notes", label: "Debit Notes", href: "/app/purchase/debit-notes", icon: FileMinus, permission: "debit_note:view",
        summary: "Debit notes for goods returned or corrections to bills.", keywords: ["purchase return", "debit note"] }),
      item({ key: "payments", label: "Supplier Payments", href: "/app/purchase/payments", icon: BadgeIndianRupee, permission: "payment:view",
        summary: "Payments made to suppliers, applied to bills.", keywords: ["supplier payment", "paid"] }),
    ],
  },
  {
    key: "accounting", label: "Accounting",
    items: [
      item({ key: "vouchers", label: "Day Book & Vouchers", href: "/app/accounting/vouchers", icon: FileText, permission: "voucher:view",
        summary: "Every entry in date order; journal and contra vouchers.", keywords: ["journal", "contra", "entries", "day book"] }),
      item({ key: "expenses", label: "Expenses", href: "/app/accounting/expenses", icon: Wallet, permission: "expense:view",
        summary: "Record business expenses paid from cash or bank.", keywords: ["spend", "cost"] }),
      item({ key: "ledgers", label: "Ledgers", href: "/app/accounting/ledgers", icon: BookOpen, permission: "ledger:view",
        summary: "Ledger accounts, balances and statements.", keywords: ["accounts", "statement", "bank account"] }),
      item({ key: "chart-of-accounts", label: "Chart of Accounts", href: "/app/accounting/chart-of-accounts", icon: Library, permission: "ledger:view",
        summary: "Account groups and the ledgers under them.", keywords: ["coa", "groups", "account groups"] }),
      item({ key: "banking", label: "Bank Reconciliation", href: "/app/accounting/banking", icon: Landmark, permission: "banking:view",
        summary: "Match your bank entries with the statement.", keywords: ["bank", "reconciliation", "cheque", "statement"] }),
    ],
  },
  {
    key: "taxation", label: "GST",
    items: [
      item({ key: "gst-dashboard", label: "GST Summary", href: "/app/taxation/gst-dashboard", icon: Percent, permission: "gst_report:view",
        summary: "Output tax, input tax and the net for a period (a summary, not a return).", keywords: ["gst", "tax", "liability"] }),
      item({ key: "gst-returns", label: "GST Returns", href: "/app/taxation/gst-returns", icon: FileJson, permission: "gst_report:view",
        summary: "GSTR-1 file for the portal and GSTR-3B figures, prepared from your books.", keywords: ["gstr", "gstr-1", "gstr1", "gstr-3b", "gstr3b", "return", "json", "filing"] }),
      item({ key: "gst-reports", label: "Sales & Purchase Registers", href: "/app/taxation/gst-reports", icon: FileSpreadsheet, permission: "gst_report:view",
        summary: "Sales and purchase registers with tax columns.", keywords: ["register", "sales register", "purchase register"] }),
      item({ key: "hsn-summary", label: "HSN Summary", href: "/app/taxation/hsn-summary", icon: Calculator, permission: "gst_report:view",
        summary: "HSN / SAC wise quantity, value and tax.", keywords: ["hsn", "sac"] }),
    ],
  },
  {
    key: "reports", label: "Reports",
    items: [
      item({ key: "financial-reports", label: "Financial Reports", href: "/app/reports/financial", icon: TrendingUp, permission: "report_financial:view",
        summary: "Trial balance, profit and loss, balance sheet.", keywords: ["profit", "loss", "balance sheet", "trial balance", "p&l"] }),
      item({ key: "sales-reports", label: "Sales Reports", href: "/app/reports/sales", icon: BarChart3, permission: "report_sales:view",
        summary: "Receivables ageing and the sales register.", keywords: ["revenue", "outstanding", "ageing"] }),
      item({ key: "purchase-reports", label: "Purchase Reports", href: "/app/reports/purchase", icon: PieChart, permission: "report_purchase:view",
        summary: "Payables ageing and the purchase register.", keywords: ["buying", "outstanding", "ageing"] }),
    ],
  },
  {
    key: "settings", label: "Settings",
    items: [
      item({ key: "business-profile", label: "Business Profile", href: "/app/settings/business", icon: Store, permission: "company:view",
        summary: "Names, address and contact details.", keywords: ["company profile", "address", "pan", "settings"] }),
      item({ key: "gst-configuration", label: "GST Configuration", href: "/app/settings/gst", icon: Percent, permission: "gst_settings:view",
        summary: "GST registrations and filing frequency.", keywords: ["gstin", "registration", "settings"] }),
      item({ key: "voucher-settings", label: "Numbering & Financial Years", href: "/app/settings/voucher", icon: SlidersHorizontal, permission: "voucher_settings:view",
        summary: "Invoice number series and closing a financial year.", keywords: ["numbering", "series", "prefix", "close year", "settings"] }),
      item({ key: "users-roles", label: "Users & Roles", href: "/app/settings/users", icon: UserCog, permission: "users:view",
        summary: "Invite people and manage what they can do.", keywords: ["team", "invite", "permissions", "staff", "settings"] }),
      item({ key: "subscription", label: "Subscription", href: "/app/settings/subscription", icon: CreditCard, permission: "subscription:view",
        summary: "Plan, licence, usage and history.", keywords: ["plan", "licence", "license", "billing", "renew", "upgrade", "settings"] }),
      item({ key: "data-export", label: "Data Export", href: "/app/settings/export", icon: Download, permission: "voucher:export",
        summary: "Download all your books as CSV files.", keywords: ["download", "backup", "csv", "export", "settings"] }),
      item({ key: "api-keys", label: "API Keys", href: "/app/settings/api-keys", icon: Plug, permission: "company:edit",
        summary: "Connect other programs (shop, POS, spreadsheet) to your books.", keywords: ["api", "integration", "connect", "developer", "key", "token", "settings"] }),
      item({ key: "recycle-bin", label: "Recycle Bin", href: "/app/settings/recycle-bin", icon: Trash2, permission: "recycle_bin:view",
        summary: "Restore deleted records for 30 days.", keywords: ["recycle bin", "trash", "deleted", "restore", "undo", "undelete"] }),
      item({ key: "security", label: "Security", href: "/app/settings/security", icon: KeyRound,
        summary: "Change password and two-factor authentication.", keywords: ["password", "2fa", "two factor", "authenticator", "settings"] }),
      item({ key: "audit-trail", label: "Audit Trail", href: "/app/settings/audit", icon: History, permission: "audit:view",
        summary: "Who changed what, and when.", keywords: ["log", "history", "activity", "settings"] }),
      item({ key: "help-guide", label: "Help Guide", href: "/app/help", icon: CircleHelp,
        summary: "What every screen is for and how to use it.", keywords: ["help", "guide", "how to", "documentation", "manual"] }),
      item({ key: "support", label: "Help & Contact", href: "/app/support", icon: LifeBuoy,
        summary: "Help Centre and contacting eGhai.", keywords: ["help", "contact", "support"] }),
    ],
  },
];

export const ALL_ITEMS: NavItem[] = [DASHBOARD_ITEM, ...NAV_GROUPS.flatMap((g) => g.items)];

export function groupOf(it: NavItem): NavGroup | undefined {
  return NAV_GROUPS.find((g) => g.items.includes(it));
}

export function findItemByHref(href: string): NavItem | undefined {
  const clean = href.replace(/\/+$/, "") || "/app";
  return ALL_ITEMS.find((i) => i.href === clean);
}

/** Does this pathname belong to the item (exact for the dashboard, prefix for everything else)? */
export function isItemActive(it: NavItem, pathname: string): boolean {
  if (it.href === "/app") return pathname === "/app";
  return pathname === it.href || pathname.startsWith(it.href + "/");
}

/** Best-matching item for a pathname (longest href wins). */
export function activeItem(pathname: string): NavItem | undefined {
  return ALL_ITEMS.filter((i) => isItemActive(i, pathname)).sort((a, b) => b.href.length - a.href.length)[0];
}

// ------------------------------------------------------------------------------------------------ quick actions
export interface QuickAction {
  key: string;
  label: string;
  icon: LucideIcon;
  href: string;
  /** Cosmetic visibility check (the server enforces permissions). */
  permission?: string;
}

/** Dashboard shortcuts. Each opens the real "create" screen. */
export const QUICK_ACTIONS: QuickAction[] = [
  { key: "new-invoice", label: "Create Sales Invoice", icon: ReceiptText, href: "/app/sales/invoices/new", permission: "sales_invoice:create" },
  { key: "new-quotation", label: "Create Quotation", icon: ScrollText, href: "/app/sales/quotations/new", permission: "quotation:create" },
  { key: "new-purchase", label: "Record Purchase Bill", icon: FilePlus, href: "/app/purchase/bills/new", permission: "purchase_bill:create" },
  { key: "new-receipt", label: "Record Receipt", icon: Receipt, href: "/app/sales/receipts/new", permission: "receipt:create" },
  { key: "record-payment", label: "Pay a Supplier", icon: BadgeIndianRupee, href: "/app/purchase/payments/new", permission: "payment:create" },
  { key: "new-customer", label: "Add Customer", icon: Users, href: "/app/customers/new", permission: "customer:create" },
  { key: "new-supplier", label: "Add Supplier", icon: Truck, href: "/app/suppliers/new", permission: "supplier:create" },
  { key: "new-product", label: "Add Product or Service", icon: Package, href: "/app/inventory/products/new", permission: "product:create" },
  { key: "import-products", label: "Import Products from CSV", icon: Package, href: "/app/inventory/products/import", permission: "product:create" },
  { key: "new-stock-adjustment", label: "Adjust Stock", icon: ClipboardList, href: "/app/inventory/adjustments/new", permission: "stock:create" },
  { key: "new-expense", label: "Record Expense", icon: Wallet, href: "/app/accounting/expenses/new", permission: "expense:create" },
  { key: "view-reports", label: "View Reports", icon: BarChart3, href: "/app/reports/financial", permission: "report_financial:view" },
];
