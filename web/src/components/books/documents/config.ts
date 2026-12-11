/**
 * Per-direction wording, API paths, UI routes and permission names for sales invoices / purchase bills and for customer
 * receipts / supplier payments. One table here keeps the shared components free of `if (direction === ...)` strings.
 *
 * Note: UI paths say `purchase`, API paths say `purchases`.
 */
import { invalidate } from "@/components/app/workspace";
import type { DocDirection } from "@/lib/books/types";

export interface DocConfig {
  direction: DocDirection;
  partyKind: "customer" | "supplier";
  /** API collection path, e.g. /app/sales/invoices. */
  apiPath: string;
  /** UI collection path, e.g. /app/sales/invoices. */
  uiPath: string;
  /** API collection path of the party list (for fetching one party by id). */
  partyApiPath: string;
  permission: string; // resource prefix, e.g. sales_invoice
  /** Singular noun used in sentences: "invoice" / "bill". */
  noun: string;
  nounPlural: string;
  /** Capitalised list title. */
  listTitle: string;
  newTitle: string;
  dateLabel: string;
  partyLabel: string;
  partyPlural: string;
  /** Label of the party's own reference number on the document. */
  referenceLabel: string;
  referenceHint: string;
  numberLabel: string;
  /** What to call the payment document that settles this one. */
  settleLabel: string;
  settleNew: string;
  settlePermission: string;
  settleKind: "receipt" | "payment";
  /** Plain-English heading printed on the document. */
  printTitle: (documentType: "tax_invoice" | "bill_of_supply") => string;
  /** Only on a credit / debit note config: what the note corrects and how it is worded. */
  note?: NoteInfo;
  /** Quotations: numbered on save, never posted, converted to an invoice instead. */
  quote?: boolean;
  /** Label of the second date ("Due date" unless set). */
  dueLabel?: string;
}

export type NoteKind = "credit_note" | "debit_note";

export interface NoteInfo {
  kind: NoteKind;
  /** Config of the invoice / bill that a note of this kind corrects. */
  original: DocConfig;
  /** "invoice" / "bill". */
  originalNoun: string;
  /** "credit" / "debit". */
  verb: "credit" | "debit";
  /** "credited" / "debited". */
  verbPast: string;
  /** What posting does, in one sentence (shown in the confirmation). */
  postEffect: string;
  /** Heading of the list on the invoice / bill that shows its notes. */
  issuedTitle: string;
  issueLabel: string;
  /** Name of the query-string parameter that pre-selects the original on /new. */
  originalParam: "invoice" | "bill";
}

export const DOC_CONFIG: Record<DocDirection, DocConfig> = {
  sale: {
    direction: "sale", partyKind: "customer", apiPath: "/app/sales/invoices", uiPath: "/app/sales/invoices", partyApiPath: "/app/customers",
    permission: "sales_invoice", noun: "invoice", nounPlural: "invoices", listTitle: "Sales Invoices", newTitle: "New sales invoice", dateLabel: "Invoice date",
    partyLabel: "Customer", partyPlural: "customers", referenceLabel: "Customer PO / reference",
    referenceHint: "Optional. Printed on the invoice, for example the customer's purchase order number.", numberLabel: "Invoice no.",
    settleLabel: "Record receipt", settleNew: "/app/sales/receipts/new", settlePermission: "receipt:create", settleKind: "receipt",
    printTitle: (t) => (t === "tax_invoice" ? "TAX INVOICE" : "BILL OF SUPPLY"),
  },
  purchase: {
    direction: "purchase", partyKind: "supplier", apiPath: "/app/purchases/bills", uiPath: "/app/purchase/bills", partyApiPath: "/app/suppliers",
    permission: "purchase_bill", noun: "bill", nounPlural: "bills", listTitle: "Purchase Bills", newTitle: "New purchase bill", dateLabel: "Bill date",
    partyLabel: "Supplier", partyPlural: "suppliers", referenceLabel: "Supplier's bill number",
    referenceHint: "The number printed on the supplier's bill. The same supplier cannot have two live bills with one number.",
    numberLabel: "Our ref.", settleLabel: "Record payment", settleNew: "/app/purchase/payments/new", settlePermission: "payment:create",
    settleKind: "payment", printTitle: () => "PURCHASE BILL",
  },
};

/** Credit notes (against sales invoices) and debit notes (against purchase bills): same screens, their own API paths and wording. */
export const NOTE_CONFIG: Record<NoteKind, DocConfig> = {
  credit_note: {
    ...DOC_CONFIG.sale, apiPath: "/app/sales/credit-notes", uiPath: "/app/sales/credit-notes", permission: "credit_note", noun: "credit note",
    nounPlural: "credit notes", listTitle: "Credit Notes", newTitle: "New credit note", dateLabel: "Note date", numberLabel: "Note no.",
    referenceLabel: "Reference", referenceHint: "", printTitle: () => "CREDIT NOTE",
    note: {
      kind: "credit_note", original: DOC_CONFIG.sale, originalNoun: "invoice", verb: "credit", verbPast: "credited", originalParam: "invoice",
      postEffect: "It reduces what the customer owes you.", issuedTitle: "Credit notes issued", issueLabel: "Issue credit note",
    },
  },
  debit_note: {
    ...DOC_CONFIG.purchase, apiPath: "/app/purchases/debit-notes", uiPath: "/app/purchase/debit-notes", permission: "debit_note", noun: "debit note",
    nounPlural: "debit notes", listTitle: "Debit Notes", newTitle: "New debit note", dateLabel: "Note date", numberLabel: "Note no.",
    referenceLabel: "Reference", referenceHint: "", printTitle: () => "DEBIT NOTE",
    note: {
      kind: "debit_note", original: DOC_CONFIG.purchase, originalNoun: "bill", verb: "debit", verbPast: "debited", originalParam: "bill",
      postEffect: "It reduces what you owe the supplier.", issuedTitle: "Debit notes issued", issueLabel: "Issue debit note",
    },
  },
};

/** Quotations: the sales invoice screens with their own API, wording and buttons. */
export const QUOTE_CONFIG: DocConfig = {
  ...DOC_CONFIG.sale, apiPath: "/app/sales/quotations", uiPath: "/app/sales/quotations", permission: "quotation", noun: "quotation",
  nounPlural: "quotations", listTitle: "Quotations", newTitle: "New quotation", dateLabel: "Quotation date", numberLabel: "Quotation no.",
  referenceLabel: "Customer enquiry / reference", referenceHint: "Optional. Printed on the quotation, for example the customer's enquiry number.",
  printTitle: () => "QUOTATION", quote: true, dueLabel: "Valid until",
};

/** The kind of note that corrects a document of this direction. */
export const noteKindOf = (direction: DocDirection): NoteKind => (direction === "sale" ? "credit_note" : "debit_note");

export interface SettleConfig {
  kind: "receipt" | "payment";
  direction: DocDirection;
  partyKind: "customer" | "supplier";
  apiPath: string;
  uiPath: string;
  permission: string;
  /** Resource name of the documents this settles (for links and list calls). */
  doc: DocConfig;
  title: string; // list title
  newTitle: string;
  noun: string; // "receipt" / "payment"
  partyLabel: string;
  partyPlural: string;
  /** "Received from" / "Paid to" */
  partyRole: string;
  accountLabel: string;
  accountHint: string;
  amountLabel: string;
  docsPlural: string;
  printTitle: string;
}

export const SETTLE_CONFIG: Record<"receipt" | "payment", SettleConfig> = {
  receipt: {
    kind: "receipt", direction: "sale", partyKind: "customer", apiPath: "/app/receipts", uiPath: "/app/sales/receipts", permission: "receipt",
    doc: DOC_CONFIG.sale, title: "Receipts", newTitle: "Record a receipt", noun: "receipt", partyLabel: "Customer", partyPlural: "customers",
    partyRole: "Received from", accountLabel: "Received into", accountHint: "The cash or bank account the money went into.",
    amountLabel: "Amount received", docsPlural: "invoices", printTitle: "PAYMENT RECEIPT",
  },
  payment: {
    kind: "payment", direction: "purchase", partyKind: "supplier", apiPath: "/app/payments", uiPath: "/app/purchase/payments", permission: "payment",
    doc: DOC_CONFIG.purchase, title: "Supplier Payments", newTitle: "Record a supplier payment", noun: "payment", partyLabel: "Supplier",
    partyPlural: "suppliers", partyRole: "Paid to", accountLabel: "Paid from", accountHint: "The cash or bank account the money came out of.",
    amountLabel: "Amount paid", docsPlural: "bills", printTitle: "PAYMENT VOUCHER",
  },
};

/** Refresh every cached books response that a sale, purchase or settlement can change (balances, outstanding, dashboards). */
export function invalidateBooks() {
  return invalidate(
    "/app/sales/", "/app/purchases/", "/app/receipts", "/app/payments", "/app/customers", "/app/suppliers", "/app/ledgers", "/app/vouchers",
    "/app/reports", "/app/dashboard",
  );
}
