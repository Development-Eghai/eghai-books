/** Labels, badge tones and cancel rules for vouchers (shared by the day book, the voucher screen and the expense screens). */
import { Badge } from "@/components/ui/layout";
import { titleCase } from "@/lib/format";
import { invalidate } from "@/components/app/workspace";

export const VOUCHER_TYPES: { key: string; label: string }[] = [
  { key: "sales", label: "Sales" },
  { key: "purchase", label: "Purchase" },
  { key: "receipt", label: "Receipt" },
  { key: "payment", label: "Payment" },
  { key: "journal", label: "Journal" },
  { key: "contra", label: "Contra" },
  { key: "expense", label: "Expense" },
];

const TONE: Record<string, "neutral" | "success" | "warning" | "danger" | "info" | "brand"> = {
  sales: "success", receipt: "success", purchase: "info", payment: "warning", expense: "warning", journal: "neutral", contra: "neutral",
};

export function voucherTypeLabel(type: string): string {
  return VOUCHER_TYPES.find((t) => t.key === type)?.label ?? titleCase(type);
}

export function VoucherTypeBadge({ type }: { type: string }) {
  return <Badge tone={TONE[type] ?? "neutral"}>{voucherTypeLabel(type)}</Badge>;
}

/** Vouchers the server lets you cancel directly (`CANCELLABLE_SOURCES` in services/settlements.py). Others belong to an invoice or bill. */
export const CANCELLABLE_SOURCES = ["manual", "receipt", "payment"];

/** Permission the server checks to cancel a voucher of this type (api/client/books.py::voucher_cancel). Cosmetic here. */
export function cancelPermission(type: string): string {
  return ({ receipt: "receipt:cancel", payment: "payment:cancel", expense: "expense:cancel" } as Record<string, string>)[type] ?? "voucher:cancel";
}

/** Where an invoice- or bill-backed voucher is cancelled from: the document list, searched by the voucher number. */
export function ownerDocumentLink(v: { type: string; source: string; number: string }): { href: string; label: string } | null {
  const q = encodeURIComponent(v.number);
  if (v.source === "sales_invoice" || v.type === "sales") return { href: `/app/sales/invoices?q=${q}`, label: "Find this invoice" };
  if (v.source === "purchase_bill" || v.type === "purchase") return { href: `/app/purchase/bills?q=${q}`, label: "Find this bill" };
  return null;
}

/** After posting or cancelling a voucher, every cached list / report / balance that could have changed is refetched. */
export function refreshAfterPosting() {
  return invalidate(
    "/app/vouchers", "/app/dashboard", "/app/reports", "/app/ledgers", "/app/sales/", "/app/purchases/", "/app/receipts", "/app/payments",
    "/app/customers", "/app/suppliers",
  );
}
