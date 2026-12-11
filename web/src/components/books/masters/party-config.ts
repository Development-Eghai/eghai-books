/** Everything that differs between the customer and supplier screens, in one place. */
import type { Party } from "@/lib/books/types";

export type PartyKind = "customer" | "supplier";

export interface PartyCfg {
  kind: PartyKind;
  /** lower-case singular / plural, for sentences */
  one: string;
  ones: string;
  /** Title-case singular / plural, for headings */
  One: string;
  Ones: string;
  /** API collection path, e.g. /app/customers */
  api: string;
  /** UI route of the list, e.g. /app/customers */
  href: string;
  /** Permission resource name (customer:view ...). */
  resource: "customer" | "supplier";
  /** Side of the ledger that is the "normal" balance for this kind. */
  natural: "Dr" | "Cr";
  /** Column / stat label for the balance. */
  balanceLabel: string;
  /** One line explaining the Dr / Cr wording for this kind. */
  balanceHelp: string;
  /** What the opposite side means (shown next to an unusual balance). */
  oppositeNote: string;
  /** Opening balance hint. */
  openingHint: string;
  /** Sales invoices (customer) or purchase bills (supplier) raised against this party. */
  docs: {
    api: string;
    permission: string;
    label: string;
    labelPlural: string;
    href: (id: string) => string;
  };
  /** Primary "create document" shortcut. */
  create: { label: string; href: (partyId: string) => string; permission: string };
  /** "Record receipt" / "Record payment" shortcut. */
  settle: { label: string; href: (partyId: string) => string; permission: string };
}

export const PARTY_CFG: Record<PartyKind, PartyCfg> = {
  customer: {
    kind: "customer", one: "customer", ones: "customers", One: "Customer", Ones: "Customers",
    api: "/app/customers", href: "/app/customers", resource: "customer", natural: "Dr",
    balanceLabel: "Owes you",
    balanceHelp: "Dr means the customer owes you. Cr means you owe the customer (for example an advance they paid).",
    oppositeNote: "you owe them",
    openingHint: "What they owed you when you started using eGhai Books. Leave blank if nothing was due.",
    docs: {
      api: "/app/sales/invoices", permission: "sales_invoice:view", label: "invoice", labelPlural: "invoices",
      href: (id) => `/app/sales/invoices/${id}`,
    },
    create: { label: "Create invoice", href: (id) => `/app/sales/invoices/new?party=${id}`, permission: "sales_invoice:create" },
    settle: { label: "Record receipt", href: (id) => `/app/sales/receipts/new?party=${id}`, permission: "receipt:create" },
  },
  supplier: {
    kind: "supplier", one: "supplier", ones: "suppliers", One: "Supplier", Ones: "Suppliers",
    api: "/app/suppliers", href: "/app/suppliers", resource: "supplier", natural: "Cr",
    balanceLabel: "You owe",
    balanceHelp: "Cr means you owe the supplier. Dr means the supplier owes you (for example an advance you paid).",
    oppositeNote: "they owe you",
    openingHint: "What you owed them when you started using eGhai Books. Leave blank if nothing was due.",
    docs: {
      // the API path is plural ("purchases"), the screen path is singular ("purchase")
      api: "/app/purchases/bills", permission: "purchase_bill:view", label: "bill", labelPlural: "bills",
      href: (id) => `/app/purchase/bills/${id}`,
    },
    create: { label: "Record bill", href: (id) => `/app/purchase/bills/new?party=${id}`, permission: "purchase_bill:create" },
    settle: { label: "Record payment", href: (id) => `/app/purchase/payments/new?party=${id}`, permission: "payment:create" },
  },
};

export const partyHref = (kind: PartyKind, id: string) => `${PARTY_CFG[kind].href}/${id}`;

/** Registered and composition parties must have a GSTIN; the other treatments must not. */
export const needsGstin = (treatment: Party["gst_treatment"] | string) => treatment === "registered" || treatment === "composition";
