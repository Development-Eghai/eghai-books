import { Badge } from "@/components/ui/layout";
import type { DocumentDetail, QuotationDetail, QuotationStage } from "@/lib/books/types";

export const STAGES: { value: QuotationStage; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "accepted", label: "Accepted" },
  { value: "declined", label: "Declined" },
  { value: "expired", label: "Expired" },
  { value: "converted", label: "Converted" },
];

const TONE: Record<QuotationStage, "neutral" | "success" | "danger" | "warning" | "info"> = {
  open: "info", accepted: "success", declined: "danger", expired: "warning", converted: "neutral",
};

export function StageBadge({ stage }: { stage: QuotationStage }) {
  return <Badge tone={TONE[stage]}>{STAGES.find((s) => s.value === stage)?.label ?? stage}</Badge>;
}

/**
 * The shared form, printable page and share buttons are built for invoices. A quotation carries the same figures, so it is
 * shown through them with the invoice-only fields empty (no payments, no voucher, never a draft or cancelled watermark).
 */
export function quotationAsDocument(q: QuotationDetail): DocumentDetail {
  return {
    ...q, status: "posted", amount_paid: null, outstanding: null, overdue: false, payment_status: null, note_kind: null, note_reason: null,
    original_invoice_id: null, original_number: null, notes_issued: [], bill_total: null, payment_details: null, voucher_id: null,
    posted_at: null, cancelled_at: null, cancel_reason: null,
  };
}
