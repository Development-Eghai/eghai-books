"use client";

import Link from "next/link";
import clsx from "clsx";
import { FileMinus } from "lucide-react";
import { useWorkspace } from "@/components/app/workspace";
import { NOTE_CONFIG, noteKindOf } from "@/components/books/documents/config";
import { StatusBadge } from "@/components/books/shared";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/layout";
import { fromPaise, sumPaise, toPaise } from "@/lib/books/decimal";
import type { DocumentDetail } from "@/lib/books/types";
import { date, money } from "@/lib/format";

/**
 * On a POSTED invoice / bill: the credit / debit notes issued against it (from `notes_issued`), what they add up to, and the
 * button that starts a new one pre-filled from this document. Sums are exact paise arithmetic on the server's amounts.
 */
export function NotesIssued({ doc }: { doc: DocumentDetail }) {
  const { can, writable } = useWorkspace();
  const nCfg = NOTE_CONFIG[noteKindOf(doc.direction)];
  const info = nCfg.note!;
  const notes = doc.notes_issued ?? [];
  const posted = notes.filter((n) => n.status === "posted");
  const creditedP = sumPaise(posted.map((n) => n.grand_total));
  const remainingP = toPaise(doc.grand_total) - creditedP;
  const full = remainingP <= 0n;
  const canView = can(`${nCfg.permission}:view`);
  const canCreate = can(`${nCfg.permission}:create`);
  const href = `${nCfg.uiPath}/new?${info.originalParam}=${doc.id}`;
  const roTitle = "Your subscription is read-only, so nothing new can be created.";

  const issue = !canCreate ? null : !writable ? (
    <Button variant="secondary" disabled title={roTitle} icon={<FileMinus size={16} aria-hidden />}>{info.issueLabel}</Button>
  ) : full ? (
    <Button variant="secondary" disabled title={`This ${info.originalNoun} has already been ${info.verbPast} in full.`} icon={<FileMinus size={16} aria-hidden />}>{info.issueLabel}</Button>
  ) : (
    <ButtonLink variant="secondary" href={href} icon={<FileMinus size={16} aria-hidden />}>{info.issueLabel}</ButtonLink>
  );

  return (
    <Card className="mb-5">
      <CardHeader
        title={info.issuedTitle}
        description={`${cap(nCfg.nounPlural)} correct this ${info.originalNoun}: goods returned, a discount after the sale or a price correction.`}
        actions={issue ?? undefined}
      />
      {notes.length === 0 ? (
        <p className="text-sm text-muted">No {nCfg.nounPlural} have been issued against this {info.originalNoun}.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse text-left text-sm">
              <caption className="sr-only">{info.issuedTitle}</caption>
              <thead>
                <tr>
                  <th scope="col" className="border-b border-line px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Number</th>
                  <th scope="col" className="border-b border-line px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Date</th>
                  <th scope="col" className="border-b border-line px-2 py-1.5 text-right text-xs font-semibold uppercase tracking-wide text-muted">Amount</th>
                  <th scope="col" className="border-b border-line px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Status</th>
                </tr>
              </thead>
              <tbody>
                {notes.map((n) => (
                  <tr key={n.id} className={clsx(n.status === "cancelled" && "text-muted")}>
                    <td className="border-b border-line-soft px-2 py-2">
                      {canView
                        ? <Link href={`${nCfg.uiPath}/${n.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">{n.number}</Link>
                        : <span className="font-medium">{n.number}</span>}
                    </td>
                    <td className="whitespace-nowrap border-b border-line-soft px-2 py-2">{date(n.invoice_date)}</td>
                    <td className={clsx("num border-b border-line-soft px-2 py-2 text-right", n.status === "cancelled" && "line-through")}>{money(n.grand_total)}</td>
                    <td className="border-b border-line-soft px-2 py-2"><StatusBadge status={n.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-ink-soft">
            {cap(info.verbPast)} so far: <span className="num font-medium text-ink">{money(fromPaise(creditedP))}</span> of{" "}
            <span className="num">{money(doc.grand_total)}</span>
            {full ? <> ({info.originalNoun} {info.verbPast} in full)</> : <> · still available to {info.verb}: <span className="num font-medium text-ink">{money(fromPaise(remainingP))}</span></>}.
            Cancelled {nCfg.nounPlural} are not counted.
          </p>
          {posted.length > 0 && (
            <p className="mt-1 text-xs text-muted">
              While posted {nCfg.nounPlural} exist, this {info.originalNoun} cannot be cancelled. Cancel the {nCfg.nounPlural} first.
            </p>
          )}
        </>
      )}
    </Card>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
