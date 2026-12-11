"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, FileOutput, Pencil, Printer, RotateCcw, XCircle } from "lucide-react";
import { ErrorState, friendlyError, useReportError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { invalidate, useWorkspace } from "@/components/app/workspace";
import { DeleteToBin } from "@/components/app/DeleteToBin";
import { QUOTE_CONFIG as cfg, invalidateBooks } from "@/components/books/documents/config";
import { friendlyFieldMessage } from "@/components/books/documents/fmt";
import { InvoicePaper, PrintPageStyle } from "@/components/books/documents/InvoicePaper";
import { ShareButtons } from "@/components/books/documents/ShareDocument";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, ConfirmDialog, PageHeader, PageSpinner } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, useApi } from "@/lib/api";
import type { DocumentDetail, QuotationDetail } from "@/lib/books/types";
import { date, money } from "@/lib/format";
import { StageBadge, quotationAsDocument } from "./shared";

function explain(e: unknown): string {
  if (e instanceof ApiError && e.status === 422 && Object.keys(e.fields).length) {
    return Object.entries(e.fields).map(([k, v]) => friendlyFieldMessage(k, v)).join(" ");
  }
  return friendlyError(e).message;
}

type Busy = null | "convert" | "open" | "accepted" | "declined";

export function QuotationView({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const report = useReportError();
  const { can, writable } = useWorkspace();
  const { data: q, error, mutate } = useApi<QuotationDetail>(`${cfg.apiPath}/${id}`);
  const [busy, setBusy] = useState<Busy>(null);
  const [confirmConvert, setConfirmConvert] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function setStatus(status: "open" | "accepted" | "declined") {
    setBusy(status);
    setActionError(null);
    try {
      const next = await post<QuotationDetail>(`${cfg.apiPath}/${id}/status`, { status });
      await mutate(next, { revalidate: false });
      toast.success(`${next.number} marked as ${status === "open" ? "open" : status}.`);
    } catch (e) {
      setActionError(explain(e));
      report(e);
    } finally {
      setBusy(null);
    }
  }

  async function convert() {
    setBusy("convert");
    setActionError(null);
    try {
      const inv = await post<DocumentDetail>(`${cfg.apiPath}/${id}/convert`);
      await invalidateBooks();
      toast.success(`Draft invoice made from ${q?.number ?? "the quotation"}. Check it and post it.`);
      router.push(`/app/sales/invoices/${inv.id}`);
    } catch (e) {
      setActionError(explain(e));
      report(e);
      setBusy(null);
      setConfirmConvert(false);
    }
  }

  const roTitle = "Your subscription is read-only, so changes are blocked.";
  const canEdit = can("quotation:edit");
  const canConvert = canEdit && can("sales_invoice:create");

  return (
    <RequirePermission permission="quotation:view" what="quotations">
      <Link href={cfg.uiPath} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 underline-offset-2 hover:underline print:hidden">
        <ArrowLeft size={15} aria-hidden /> Quotations
      </Link>
      {error ? <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't open this quotation" />
        : !q ? <PageSpinner />
        : (() => {
          const converted = q.stage === "converted";
          const doc = quotationAsDocument(q);
          return (
            <>
              <PrintPageStyle />
              <div className="print:hidden">
                <PageHeader
                  title={<span className="flex flex-wrap items-center gap-2">{q.number} <StageBadge stage={q.stage} /></span>}
                  description={`${q.party_name ?? q.party.name} · ${money(q.grand_total)}${q.reference_no ? ` · Ref ${q.reference_no}` : ""}`}
                  actions={
                    <>
                      <Button variant="secondary" icon={<Printer size={16} aria-hidden />} onClick={() => window.print()}>Print / Save as PDF</Button>
                      <ShareButtons doc={doc} noun="quotation" dueLabel="Valid until" />
                      {!converted && canEdit && (writable
                        ? <ButtonLink variant="secondary" href={`${cfg.uiPath}/${q.id}/edit`} icon={<Pencil size={16} aria-hidden />}>Edit</ButtonLink>
                        : <Button variant="secondary" disabled title={roTitle} icon={<Pencil size={16} aria-hidden />}>Edit</Button>)}
                      {!converted && canEdit && q.status !== "accepted" && q.status !== "declined" && (
                        <Button variant="secondary" icon={<XCircle size={16} aria-hidden />} loading={busy === "declined"} disabled={!writable || busy !== null}
                          title={writable ? undefined : roTitle} onClick={() => void setStatus("declined")}>Mark declined</Button>
                      )}
                      {!converted && canEdit && q.status === "open" && (
                        <Button variant="secondary" icon={<CheckCircle2 size={16} aria-hidden />} loading={busy === "accepted"} disabled={!writable || busy !== null}
                          title={writable ? undefined : roTitle} onClick={() => void setStatus("accepted")}>Mark accepted</Button>
                      )}
                      {!converted && canEdit && q.status !== "open" && (
                        <Button variant="secondary" icon={<RotateCcw size={16} aria-hidden />} loading={busy === "open"} disabled={!writable || busy !== null}
                          title={writable ? undefined : roTitle} onClick={() => void setStatus("open")}>Reopen</Button>
                      )}
                      {!q.invoice && canEdit && (
                        <DeleteToBin path={`${cfg.apiPath}/${q.id}`} noun="quotation" name={q.number} disabled={!writable || busy !== null}
                          title={writable ? undefined : roTitle}
                          onDeleted={async () => { await invalidate(cfg.apiPath); router.push(cfg.uiPath); }} />
                      )}
                      {!converted && q.status !== "declined" && canConvert && (
                        <Button icon={<FileOutput size={16} aria-hidden />} disabled={!writable || busy !== null} title={writable ? undefined : roTitle}
                          onClick={() => setConfirmConvert(true)}>Convert to invoice</Button>
                      )}
                    </>
                  }
                />
                <ReadOnlyNotice />
                {actionError && <Alert tone="danger" title="That did not go through" className="mb-4">{actionError}</Alert>}
                {converted && q.invoice && (
                  <Alert tone="success" className="mb-4" title={`Converted to invoice ${q.invoice.number ?? "(draft)"}`}
                    actions={can("sales_invoice:view")
                      ? <Link href={`/app/sales/invoices/${q.invoice.id}`} className="text-sm font-medium text-brand-700 underline underline-offset-2">Open the invoice</Link>
                      : undefined}>
                    {q.invoice.status === "draft"
                      ? "The invoice is still a draft. Check it and post it to record the sale."
                      : "The sale is recorded in your books. To change this quotation, cancel that invoice first."}
                  </Alert>
                )}
                {q.stage === "expired" && q.due_date && (
                  <Alert tone="warning" className="mb-4" title="Past its valid-until date">
                    It was valid until {date(q.due_date)}. Edit it to offer new prices or a later date, or convert it if the customer has agreed.
                  </Alert>
                )}
                {q.stage === "declined" && (
                  <Alert tone="info" className="mb-4" title="Marked as declined">Reopen it if the customer comes back to it.</Alert>
                )}
                <p className="mb-3 text-xs text-muted">
                  A quotation is not recorded in your books and does not move stock. Print / Save as PDF prints only the quotation below.
                </p>
              </div>
              <InvoicePaper doc={doc} direction="sale" config={cfg} />
            </>
          );
        })()}

      <ConfirmDialog
        open={confirmConvert} title="Convert to invoice?" confirmLabel="Make draft invoice" loading={busy === "convert"}
        message={
          <>
            <p>A draft sales invoice dated today is made with these lines, prices and terms. Nothing is recorded in your books until you post it.</p>
            <p className="mt-2">If an item&apos;s details or the customer&apos;s GST state have changed since the quotation, the invoice uses the current ones.</p>
          </>
        }
        onConfirm={() => void convert()} onCancel={() => setConfirmConvert(false)}
      />
    </RequirePermission>
  );
}
