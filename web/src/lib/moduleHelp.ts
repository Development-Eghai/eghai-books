/**
 * Plain-language help for every screen in the client app: what it is, why it exists, how to use it and the words it uses.
 * Keyed by the module key in components/app/modules.ts. Used by the ⓘ buttons in the sidebar, the "Help for this page"
 * button, the in-app Help Guide (/app/help) and the public Help Centre on the website. Describe only what the product
 * does today; eGhai Books never files GST returns or creates e-invoices / e-way bills.
 */
export interface ModuleHelp {
  title: string;
  group: string;
  what: string;
  why: string;
  how: string[];
  terms?: [string, string][];
}

export const HELP_GROUP_ORDER = ["Overview", "Business", "Inventory", "Sales", "Purchase", "Accounting", "GST", "Reports", "Settings", "Help"];

export const MODULE_HELP: Record<string, ModuleHelp> = {
  // ------------------------------------------------------------------------------------------------ overview
  dashboard: {
    title: "Dashboard", group: "Overview",
    what: "The first screen after you sign in: this month's sales and purchases, cash and bank balances, what customers owe you and what you owe suppliers, stock value, alerts and your setup checklist.",
    why: "So you can see how the business is doing and what needs attention without opening reports one by one.",
    how: ["Use the quick actions to create an invoice, a bill or a receipt in one click.", "Follow the setup checklist until every step is ticked.", "Click any figure to open the report behind it."],
    terms: [["Receivables", "Money customers still owe you for posted invoices."], ["Payables", "Money you still owe suppliers for posted bills."]],
  },
  // ------------------------------------------------------------------------------------------------ business
  customers: {
    title: "Customers", group: "Business",
    what: "Your list of customers (the people and businesses you sell to) with their GSTIN, state, address, contact details, credit period and what each one owes you.",
    why: "An invoice needs a customer. Saving them once fills in their details on every invoice, decides whether GST is CGST + SGST or IGST (from their state), and keeps a running account of what they owe.",
    how: ["Click Add customer and enter the name. For a GST-registered customer, enter the 15-character GSTIN: the state is read from it.", "Set a credit period (for example 30 days) so invoices get a due date automatically.", "Open a customer to see their invoices, receipts and balance."],
    terms: [["GSTIN", "The customer's 15-character GST number. eGhai Books checks its format and check digit only; it does not look it up on the GST portal."], ["Sundry Debtors", "The account group where every customer's ledger sits."], ["Credit period", "How many days the customer has to pay."]],
  },
  suppliers: {
    title: "Suppliers", group: "Business",
    what: "Your list of suppliers (the people and businesses you buy from) with their GSTIN, state, contact details and what you owe each one.",
    why: "A purchase bill needs a supplier. Saving them once fills in their details and keeps a running account of what you owe.",
    how: ["Click Add supplier, enter the name and, if registered, the GSTIN.", "Open a supplier to see their bills, your payments and the balance."],
    terms: [["Sundry Creditors", "The account group where every supplier's ledger sits."]],
  },
  companies: {
    title: "Companies", group: "Business",
    what: "The companies whose books you keep in this account. Each company has its own books, numbering, GST registrations and reports.",
    why: "If you run more than one business, each needs separate accounts. Switch between them from the company name at the top.",
    how: ["Add another company here if your plan allows it.", "Use the company switcher at the top of the screen to move between them."],
  },
  branches: {
    title: "Branches", group: "Business",
    what: "The locations of the current company, including the head office.",
    why: "So documents and users can be linked to the place they belong to.",
    how: ["Add a branch with its name, code and address.", "Pick the branch at the top of the screen to work in it."],
  },
  // ------------------------------------------------------------------------------------------------ inventory
  products: {
    title: "Products & Services", group: "Inventory",
    what: "Everything you sell or buy, with its HSN / SAC code, unit, GST rate, prices, stock group and (for products) the quantity in stock.",
    why: "Pick an item on an invoice or bill and its HSN, unit, rate and GST are filled in for you. Products also keep track of stock; services do not.",
    how: ["Click Add product or service, or Import from CSV to add many at once (download the sample file to see the format).", "Choose Product for goods you stock, Service for work you charge for.", "Set a reorder level to be warned when stock runs low.", "Barcode: click the Barcode box and scan the product with any USB or Bluetooth scanner, so it can be scanned into invoices later."],
    terms: [["Barcode", "The number printed under the product's bars (EAN / UPC), or your own label. A scanner types it like a keyboard, so no setup is needed."], ["HSN / SAC", "The code that classifies goods (HSN) or services (SAC, starting with 99) under GST."], ["Unit", "How the item is counted, like Nos, Kg or Box."]],
  },
  "stock-groups": {
    title: "Stock Groups", group: "Inventory",
    what: "Headings you file products under, like Electronics › Mobiles. Groups can sit inside other groups. Products with no group sit under Primary.",
    why: "To see stock totals by group in the Stock Summary instead of one long list.",
    how: ["Click New group, give it a name and choose what it sits under.", "Open a product and pick its stock group.", "In the Stock Summary, filter by a group or tick Subtotal by group."],
  },
  stock: {
    title: "Stock Summary", group: "Inventory",
    what: "How much of each product you hold and what it is worth, on any date, with products at or below their reorder level and any negative stock flagged.",
    why: "To know what to reorder and what your stock is worth. The same value appears as closing stock in your profit and loss and balance sheet.",
    how: ["Change the As of date to see stock on an earlier day.", "Click a product to see every movement in and out (its stock ledger).", "Use Adjust stock to enter opening stock or correct a count."],
    terms: [["Weighted average cost", "Stock is valued at the average purchase cost (before GST) of what you bought and brought in."], ["Negative stock", "More was sold than was bought or entered. Record the missing purchase or opening stock."]],
  },
  "stock-adjustments": {
    title: "Stock Adjustments", group: "Inventory",
    what: "Opening stock, and corrections for damage, loss or a physical count. Purchases, sales and returns move stock by themselves.",
    why: "When you start using eGhai Books you already have goods on the shelf; enter them as opening stock. Later, correct the books when the real count differs.",
    how: ["Click New adjustment, choose Opening stock or Adjustment, and add the products with their quantity (and cost for additions).", "A posted adjustment cannot be edited; cancel it with a reason and enter a new one."],
  },
  // ------------------------------------------------------------------------------------------------ sales
  quotations: {
    title: "Quotations", group: "Sales",
    what: "Price offers (estimates) you send to customers before a sale, with GST worked out exactly as on an invoice. A quotation does not touch your books or stock.",
    why: "Customers often ask for a price first. When they agree, one click turns the quotation into an invoice, so nothing is typed twice.",
    how: ["Click New quotation, pick the customer and add the lines, as on an invoice. Set Valid until if the prices are only offered for a time.", "Save it to give it a number, then Print / Save as PDF, Email or WhatsApp it.", "Mark it Accepted or Declined when the customer answers. Click Convert to invoice to make a draft sales invoice from it; check it and post it."],
    terms: [["Expired", "Still open after its Valid until date. You can still edit it or convert it."], ["Converted", "A sales invoice was made from it. To change the quotation again, delete the draft invoice or cancel the posted one first."]],
  },
  invoices: {
    title: "Invoices", group: "Sales",
    what: "Your sales invoices (tax invoices, or bills of supply when no GST applies). The tax is worked out for you, and posting records the sale in your books and moves stock.",
    why: "An invoice is the legal record of a sale. It tells the customer what to pay and adds the sale, the GST and the amount due to your accounts.",
    how: ["Click New invoice, pick the customer, then add lines: pick an item, set the quantity, rate, discount and GST %. Use the ▲▼ arrows or ↑ / ↓ keys to change numbers.", "With a barcode scanner: click the scan box above the lines and scan each product. Scanning the same product again adds one more.", "Save draft to finish later, or Save & post to give it a number and record it.", "On a posted invoice use Print / Save as PDF, Email or WhatsApp, and Record receipt when the customer pays."],
    terms: [["Draft", "Not yet in your books; it has no number and can be edited or deleted."], ["Posted", "Recorded in your books with a number; it can no longer be edited, only cancelled with a reason."], ["CGST + SGST / IGST", "Within your state the GST is split into central and state tax; to another state it is one integrated tax (IGST)."], ["Place of supply", "The state where the sale is delivered; it decides which GST applies."]],
  },
  "credit-notes": {
    title: "Credit Notes", group: "Sales",
    what: "Documents that reduce what a customer owes on an invoice: goods returned, a discount given after the sale, or a price correction.",
    why: "A posted invoice is never edited. A credit note corrects it properly, with its own number and GST, and returned goods go back into stock.",
    how: ["Click New credit note, choose the customer and the invoice, and choose the reason.", "Adjust the lines to what is being credited and post it."],
  },
  receipts: {
    title: "Receipts", group: "Sales",
    what: "Money received from customers into cash or a bank account, applied to the invoices it pays.",
    why: "Recording receipts keeps each customer's balance and each invoice's paid / due status right, and updates your cash and bank balances.",
    how: ["Click New receipt (or Record receipt on an invoice), pick the customer and the account the money came into.", "Enter the amount and apply it to one or more invoices; anything left stays as an advance on the customer's account."],
  },
  // ------------------------------------------------------------------------------------------------ purchase
  "purchase-bills": {
    title: "Purchase Bills", group: "Purchase",
    what: "Bills you receive from suppliers, entered with their lines and GST. Posting records the purchase, the input tax and what you owe, and adds the goods to stock.",
    why: "To know what you owe, what you bought and the GST you paid on purchases.",
    how: ["Click New bill, pick the supplier, enter the supplier's bill number and date, and add the lines.", "If the supplier's total differs by rounding, enter their total; up to ₹1 of difference is accepted."],
    terms: [["Input tax", "GST you paid on purchases. Whether you can claim it is a matter for your GST return and your tax adviser."]],
  },
  "debit-notes": {
    title: "Debit Notes", group: "Purchase",
    what: "Documents that reduce what you owe a supplier on a bill: goods you returned, or a correction to the bill.",
    why: "Like a credit note on the sales side, it corrects a posted bill properly; returned goods leave your stock.",
    how: ["Click New debit note, choose the supplier and the bill, choose the reason, and post it."],
  },
  payments: {
    title: "Supplier Payments", group: "Purchase",
    what: "Money paid to suppliers from cash or a bank account, applied to the bills it settles.",
    why: "Keeps what you owe each supplier, and your cash and bank balances, right.",
    how: ["Click New payment (or Pay on a bill), pick the supplier and the account you paid from, and apply the amount to bills."],
  },
  // ------------------------------------------------------------------------------------------------ accounting
  vouchers: {
    title: "Day Book & Vouchers", group: "Accounting",
    what: "Every entry in your books in date order, and the place to make journal and contra entries yourself.",
    why: "Invoices, bills, receipts and payments create their entries automatically. Anything else (depreciation, a transfer between bank and cash, a correction) is entered here as a voucher.",
    how: ["Pick a date range to see the day book.", "Create a journal voucher: each line debits or credits a ledger, and the total debits must equal the total credits.", "A posted voucher is cancelled with a reason, never edited."],
    terms: [["Voucher", "One accounting entry, with its own number."], ["Debit / Credit", "The two sides of every entry; they always balance."], ["Contra", "Money moved between your own cash and bank accounts."]],
  },
  expenses: {
    title: "Expenses", group: "Accounting",
    what: "Quick entry for business expenses you paid, like rent, electricity, fuel or salaries, from cash or a bank account.",
    why: "Expenses reduce your profit. Recording them gives a true profit and loss and keeps your cash and bank balances right.",
    how: ["Click New expense, choose the expense ledger, the account you paid from, the date and amount, and save."],
  },
  ledgers: {
    title: "Ledgers", group: "Accounting",
    what: "All your accounts (cash, bank, sales, purchases, expenses, taxes, capital and more) with their balances, and a statement of every entry in each one.",
    why: "Every amount in your books lands in a ledger. A ledger statement answers \"what happened in this account?\"",
    how: ["Click a ledger to see its statement for any period.", "Add a ledger for a new bank account or a new kind of expense or income. For a bank account, enter its bank name, account number and IFSC."],
  },
  "chart-of-accounts": {
    title: "Chart of Accounts", group: "Accounting",
    what: "The tree of account groups (Assets, Liabilities, Income, Expenses and their sub-groups) with the ledgers under each.",
    why: "Groups decide where each ledger appears in the balance sheet and the profit and loss, and give subtotals.",
    how: ["Add your own group under a standard one, for example Office Expenses under Indirect Expenses.", "Standard groups cannot be renamed or deleted, because the books rely on them."],
  },
  banking: {
    title: "Bank Reconciliation", group: "Accounting",
    what: "A list of the entries in a bank account where you mark the date each one actually cleared at the bank.",
    why: "Your books and your bank statement often differ for a few days (cheques not yet cleared). Reconciling shows the difference, so mistakes and missing entries stand out.",
    how: ["Choose the bank account, then enter the cleared date for each entry from your bank statement.", "Compare the balance as per bank with the closing balance on your statement."],
  },
  // ------------------------------------------------------------------------------------------------ GST
  "gst-dashboard": {
    title: "GST Summary", group: "GST",
    what: "For a period: the GST on your sales (output tax), the GST on your purchases (input tax) and the difference.",
    why: "To get an idea of the GST position before you or your tax adviser prepare the return. It is a summary of your books, not a GST return, and eGhai Books does not file anything.",
    how: ["Choose the month or quarter.", "Share the figures and the registers with your tax adviser."],
    terms: [["Output tax", "GST charged on your sales."], ["Input tax", "GST paid on your purchases."]],
  },
  "gst-reports": {
    title: "Sales & Purchase Registers", group: "GST",
    what: "Lists of every sales document and purchase bill in a period, with taxable value and CGST, SGST and IGST columns.",
    why: "Your tax adviser needs these to prepare GST returns. They can be downloaded as CSV.",
    how: ["Choose the period and the register, then download."],
  },
  "gst-returns": {
    title: "GST Returns", group: "GST",
    what: "GSTR-1 and GSTR-3B prepared from your posted invoices, credit notes, bills and debit notes, for one GSTIN and one month or quarter.",
    why: "Instead of typing every invoice on the portal, download the GSTR-1 file and upload it, and check each GSTR-3B box against your books. Nothing is filed for you.",
    how: [
      "Post all invoices and notes for the period first; drafts are left out.",
      "GSTR-1: download the JSON, then on the GST portal open Returns Dashboard › GSTR-1 › Prepare offline › Upload (or open it in the GST Returns Offline Tool). Check every table, then file.",
      "Enter nil-rated / exempt / non-GST totals (Table 8) on the portal yourself; they are shown on the page.",
      "GSTR-3B: compare each box with what the portal fills in, then file on the portal.",
    ],
  },
  "hsn-summary": {
    title: "HSN Summary", group: "GST",
    what: "Your sales for a period totalled by HSN / SAC code: quantity, taxable value and tax.",
    why: "GST returns ask for an HSN-wise summary; this gives your adviser the figures from your books.",
    how: ["Choose the period. Make sure every item has the right HSN / SAC code in Products & Services."],
  },
  // ------------------------------------------------------------------------------------------------ reports
  "financial-reports": {
    title: "Financial Reports", group: "Reports",
    what: "The trial balance, the profit and loss account and the balance sheet, for any period, worked out from your posted entries.",
    why: "They answer the big questions: did the business make a profit, what does it own and what does it owe?",
    how: ["Choose the tab and the period.", "Click an account to open its ledger statement."],
    terms: [["Trial balance", "Every ledger's balance; total debits equal total credits."], ["Profit and loss", "Income minus expenses for the period, including opening and closing stock."], ["Balance sheet", "What the business owns (assets) and owes (liabilities and capital) on a date."]],
  },
  "sales-reports": {
    title: "Sales Reports", group: "Reports",
    what: "What customers owe you, split by how long it has been due (ageing), and the sales register.",
    why: "To know whom to chase for payment, and to review your sales.",
    how: ["Open the receivables ageing and follow up the oldest amounts first."],
    terms: [["Ageing", "Amounts due grouped by how many days they are overdue."]],
  },
  "purchase-reports": {
    title: "Purchase Reports", group: "Reports",
    what: "What you owe suppliers, split by how long it has been due, and the purchase register.",
    why: "To plan payments and review your purchases.",
    how: ["Open the payables ageing to see which bills fall due first."],
  },
  // ------------------------------------------------------------------------------------------------ settings
  "business-profile": {
    title: "Business Profile", group: "Settings",
    what: "Your business name, legal name, address and contact details, your logo, and the bank account / UPI ID printed on invoices.",
    why: "These details appear at the top of the app and on every document you issue.",
    how: ["Upload your logo (PNG, JPG or WebP, up to 300 KB).", "Under Payment details on invoices, choose your bank account and enter your UPI ID; invoices then show how to pay, with a UPI QR code for the balance due."],
  },
  "gst-configuration": {
    title: "GST Configuration", group: "Settings",
    what: "Your GST registrations (GSTIN, state, type) and which one issues your invoices by default.",
    why: "The GSTIN and state on your invoices, and whether tax is CGST + SGST or IGST, come from here.",
    how: ["Add each registration you hold. The GSTIN is checked for format and check digit only."],
  },
  "voucher-settings": {
    title: "Numbering & Financial Years", group: "Settings",
    what: "How your invoice, bill, receipt and voucher numbers are formed, and your financial years.",
    why: "Numbers must be in an unbroken series per financial year. Closing a year stops anyone entering or changing anything dated in it.",
    how: ["Change the prefix, digits or start number of a series before you start using it.", "Close a financial year once its books are final; it can be reopened with a reason."],
  },
  "users-roles": {
    title: "Users & Roles", group: "Settings",
    what: "The people who can sign in to this business, and the role that decides what each of them can see and do.",
    why: "So staff can do their work (for example raise invoices) without seeing profit figures or changing settings.",
    how: ["Click Invite, enter their email and choose a role. They get an email to join.", "Create a custom role if the standard ones don't fit."],
  },
  subscription: {
    title: "Subscription", group: "Settings",
    what: "Your plan, trial or licence dates, usage against the plan's limits, and your subscription history.",
    why: "To know when to renew and what your plan includes.",
    how: ["Renew or change plan from here before the end date to avoid read-only mode."],
  },
  "data-export": {
    title: "Data Export", group: "Settings",
    what: "One download of all your books as CSV files in a zip: customers, suppliers, items, stock, vouchers, journal lines, invoices and more.",
    why: "Your data is yours. Keep a copy, or hand it to your accountant.",
    how: ["Click Download. The files open in Excel or any spreadsheet."],
  },
  "api-keys": {
    title: "API Keys", group: "Settings",
    what: "Keys that let other programs, such as your online shop, a POS app, a spreadsheet or an automation tool, read and add data in eGhai Books without anyone signing in.",
    why: "So orders from your shop can become invoices automatically, stock can be checked from elsewhere, and nobody has to type the same thing twice.",
    how: ["Click Create API key, name it after the program that will use it, and choose Read only or Read and write.", "Copy the key at once: it is shown only once. Paste it into the other program's settings.", "Revoke a key the moment you stop using that program or think the key has leaked.", "Developers: the full guide with examples is at /developers on the eGhai Books website."],
    terms: [["API", "A way for two programs to talk to each other. eGhai Books answers requests from other programs that hold a valid key."], ["Read only", "The program can look at your data but cannot change anything."], ["Revoke", "Switch a key off for good. Programs using it stop working immediately."]],
  },
  "recycle-bin": {
    title: "Recycle Bin", group: "Settings",
    what: "Everything deleted in eGhai Books: customers, suppliers, products, ledgers, account and stock groups, quotations, draft invoices, bills and notes, and custom roles. Each stays here for 30 days.",
    why: "So a mistaken delete is never a disaster. Restoring puts the record back exactly as it was, with the same links and history.",
    how: ["Find the record by name or type and click Restore. It opens once it is back.", "If restoring is refused, the message says why: for example a new record took the same name, or its group was deleted too (restore that first).", "Owners and administrators can Delete for good, or Empty the recycle bin. After 30 days items are removed automatically."],
    terms: [["Posted documents", "Posted invoices, bills, notes, receipts, payments and vouchers are never deleted. They are cancelled with a reason and stay on record."], ["Audit trail", "Every delete, restore and permanent removal is recorded there, even after the item has left the bin."]],
  },
  security: {
    title: "Security", group: "Settings",
    what: "Your password, two-factor authentication and your signed-in sessions.",
    why: "Your books hold sensitive information; two-factor authentication stops someone who only knows your password.",
    how: ["Turn on two-factor authentication with an authenticator app.", "Sign out sessions you don't recognise."],
  },
  "audit-trail": {
    title: "Audit Trail", group: "Settings",
    what: "A tamper-evident record of important actions in this business: who did what, and when.",
    why: "Accountability: posted documents are never silently changed, and every cancellation, setting change and sign-in is recorded.",
    how: ["Filter by person, action or date to find a change."],
  },
  // ------------------------------------------------------------------------------------------------ help
  support: {
    title: "Help & Contact", group: "Help",
    what: "Links to the Help Centre and the ways to contact the eGhai team.",
    why: "For questions the guides don't answer.",
    how: ["Include your client code and what you were trying to do when you write to support."],
  },
  "help-guide": {
    title: "Help Guide", group: "Help",
    what: "This guide: every screen in eGhai Books, what it is for and how to use it.",
    why: "So you never have to guess what a menu item means.",
    how: ["Search for a word, or click ⓘ next to any item in the menu for a short explanation."],
  },
};
