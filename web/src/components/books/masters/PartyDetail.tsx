"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Power, Trash2 } from "lucide-react";
import { Alert, Badge, Card, CardHeader, DefList, EmptyState, Modal, PageSpinner, Pagination, Skeleton, Stat, Table, TableWrap, Tabs, Td, Th } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, del, post, useApi } from "@/lib/api";
import { date, money } from "@/lib/format";
import { GST_TREATMENT_LABEL, type DocumentSummary, type Page, type Party } from "@/lib/books/types";
import { ErrorState, friendlyError, useReportError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { invalidate, useWorkspace } from "@/components/app/workspace";
import { DrCrText, PaymentBadge, StatusBadge } from "@/components/books/shared";
import { isZeroAmount } from "./amount";
import { LedgerStatementView } from "./LedgerStatementView";
import { PartyBalance } from "./parts";
import { PARTY_CFG, partyHref, type PartyKind } from "./party-config";

type TabKey = "overview" | "documents" | "statement";

export function PartyDetail({ kind, id }: { kind: PartyKind; id: string }) {
  const cfg = PARTY_CFG[kind];
  return (
    <RequirePermission permission={`${cfg.resource}:view`} what={cfg.ones}>
      <Inner kind={kind} id={id} />
    </RequirePermission>
  );
}

function Inner({ kind, id }: { kind: PartyKind; id: string }) {
  const cfg = PARTY_CFG[kind];
  const router = useRouter();
  const toast = useToast();
  const report = useReportError();
  const { can, canEdit } = useWorkspace();
  const { data: p, error, isLoading, mutate } = useApi<Party>(`${cfg.api}/${id}`);
  const [tab, setTab] = useState<TabKey>("overview");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<{ message: string; conflict: boolean } | null>(null);

  if (error) {
    if (error.status === 404) {
      return <EmptyState title={`${cfg.One} not found`} description="It may have been deleted, or the link is wrong." action={<ButtonLink href={cfg.href} variant="secondary">Back to {cfg.ones}</ButtonLink>} />;
    }
    return <ErrorState error={error} onRetry={() => void mutate()} title={`We couldn't load this ${cfg.one}`} />;
  }
  if (isLoading || !p) return <><PageSpinner label={`Loading ${cfg.one}…`} /></>;

  const mayEdit = can(`${cfg.resource}:edit`);
  const editable = canEdit(`${cfg.resource}:edit`);
  const canStatement = can("report_financial:view");
  const canDocs = can(cfg.docs.permission);
  const canCreateDoc = canEdit(cfg.create.permission) && p.is_active;
  const canSettle = canEdit(cfg.settle.permission) && p.is_active;

  async function setActive(next: boolean) {
    setBusy(true);
    try {
      const updated = await post<Party>(`${cfg.api}/${id}/active`, { is_active: next });
      await mutate(updated, { revalidate: false });
      void invalidate(cfg.api, "/app/ledgers");
      toast.success(next ? `${cfg.One} activated.` : `${cfg.One} deactivated. It no longer appears when you pick a ${cfg.one}.`);
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setDeleteError(null);
    try {
      await del(`${cfg.api}/${id}`);
      toast.success(`${cfg.One} moved to the Recycle Bin.`);
      void invalidate(cfg.api, "/app/ledgers", "/app/dashboard");
      router.push(cfg.href);
    } catch (e) {
      setDeleteError({ message: friendlyError(e).message, conflict: e instanceof ApiError && e.status === 409 });
    } finally {
      setBusy(false);
    }
  }

  const tabs: { key: TabKey; label: ReactNode }[] = [
    { key: "overview", label: "Overview" },
    ...(canDocs ? [{ key: "documents" as const, label: "Documents" }] : []),
    ...(canStatement ? [{ key: "statement" as const, label: "Statement" }] : []),
  ];

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={cfg.href} className="text-sm font-medium text-brand-700 hover:underline">← {cfg.Ones}</Link>
          <h1 className="mt-1 break-words text-xl font-semibold text-ink sm:text-2xl">{p.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {p.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
            <Badge tone="info">{GST_TREATMENT_LABEL[p.gst_treatment]}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted">{[p.gstin, p.state_name].filter(Boolean).join(" · ") || (p.gst_treatment === "consumer" ? "Consumer, no GSTIN" : "No GSTIN")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreateDoc && <ButtonLink href={cfg.create.href(p.id)}>{cfg.create.label}</ButtonLink>}
          {canSettle && <ButtonLink href={cfg.settle.href(p.id)} variant="secondary">{cfg.settle.label}</ButtonLink>}
          {mayEdit && editable && <ButtonLink href={`${partyHref(kind, p.id)}/edit`} variant="secondary" icon={<Pencil size={15} aria-hidden />}>Edit</ButtonLink>}
          {mayEdit && editable && (
            <Button variant="secondary" loading={busy && !confirmDelete} icon={<Power size={15} aria-hidden />} onClick={() => void setActive(!p.is_active)}>
              {p.is_active ? "Deactivate" : "Activate"}
            </Button>
          )}
          {mayEdit && editable && (
            <Button variant="ghost" className="text-danger-700" icon={<Trash2 size={15} aria-hidden />} onClick={() => { setDeleteError(null); setConfirmDelete(true); }}>Delete</Button>
          )}
        </div>
      </div>

      <ReadOnlyNotice />
      {!p.is_active && (
        <Alert tone="warning" className="mb-4" title={`This ${cfg.one} is inactive`}>
          Inactive {cfg.ones} can&apos;t be picked on new documents, but their history and balance stay on record.{mayEdit && editable ? " Activate them to use them again." : ""}
        </Alert>
      )}

      <Tabs tabs={tabs} value={tab} onChange={setTab} className="mb-5" />

      {tab === "overview" && <Overview kind={kind} p={p} />}
      {tab === "documents" && canDocs && <Documents kind={kind} partyId={p.id} />}
      {tab === "statement" && canStatement && (
        <div role="tabpanel" aria-label="Statement">
          <p className="mb-3 text-sm text-muted">Every entry on this {cfg.one}&apos;s ledger, with a running balance.</p>
          <LedgerStatementView ledgerId={p.ledger_id} variant="embedded" />
        </div>
      )}

      <Modal
        open={confirmDelete} onClose={() => setConfirmDelete(false)} size="sm" title={`Delete ${p.name}?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={busy}>Cancel</Button>
            {deleteError?.conflict && p.is_active && (
              <Button variant="secondary" disabled={busy} onClick={() => { setConfirmDelete(false); void setActive(false); }}>Deactivate instead</Button>
            )}
            {!deleteError?.conflict && <Button variant="danger" loading={busy} onClick={() => void remove()}>Delete {cfg.one}</Button>}
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink-soft">
          <p>The {cfg.one} and its ledger move to the Recycle Bin. They can be restored from Settings → Recycle Bin for 30 days.</p>
          <p>If there are any invoices, vouchers or other transactions for them, deleting is not allowed. Deactivate instead to keep the history.</p>
          {deleteError && <Alert tone="danger">{deleteError.message}</Alert>}
        </div>
      </Modal>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ overview
function Overview({ kind, p }: { kind: PartyKind; p: Party }) {
  const cfg = PARTY_CFG[kind];
  const ob = p.opening_balance;
  const address = [p.address_line1, p.address_line2, [p.city, p.pin_code].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return (
    <div role="tabpanel" aria-label="Overview" className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="Current balance" value={<PartyBalance kind={kind} balance={p.balance} align="left" />} hint={cfg.balanceHelp} />
        <Stat
          label="Opening balance"
          value={ob ? (isZeroAmount(ob.amount) ? <span className="num">{money("0")}</span> : <DrCrText value={ob} />) : "—"}
          hint="What stood on the books when you started using eGhai Books."
        />
      </div>

      <Card>
        <CardHeader title="Profile" />
        <DefList items={[
          { label: "GST treatment", value: GST_TREATMENT_LABEL[p.gst_treatment] },
          {
            label: "GSTIN",
            value: p.gstin ? (
              <>
                <span className="font-mono text-[13px]">{p.gstin}</span>
                <span className="block text-xs text-muted">Format and check digit were checked when saved. It has not been verified on the GST portal.</span>
              </>
            ) : "None",
          },
          { label: "PAN", value: p.pan ? <span className="font-mono text-[13px]">{p.pan}</span> : "—" },
          { label: "State", value: p.state_name ?? "—" },
          { label: "Address", value: address || "—" },
          { label: "Contact person", value: p.contact_person ?? "—" },
          { label: "Phone", value: p.phone ?? "—" },
          { label: "Email", value: p.email ?? "—" },
          { label: "Credit period", value: p.credit_period_days == null ? "—" : `${p.credit_period_days} day${p.credit_period_days === 1 ? "" : "s"}` },
          { label: "Credit limit", value: p.credit_limit ? money(p.credit_limit) : "—" },
        ]} />
        {p.notes && (
          <div className="mt-4 border-t border-line-soft pt-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted">Notes</p>
            <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{p.notes}</p>
          </div>
        )}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ documents
const DOC_PAGE = 25;

function Documents({ kind, partyId }: { kind: PartyKind; partyId: string }) {
  const cfg = PARTY_CFG[kind];
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useApi<Page<DocumentSummary>>(cfg.docs.api, {
    params: { party_id: partyId, limit: DOC_PAGE, offset: (page - 1) * DOC_PAGE },
    swr: { keepPreviousData: true },
  });
  return (
    <div role="tabpanel" aria-label="Documents">
      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} title={`We couldn't load the ${cfg.docs.labelPlural}`} />
      ) : !data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
      ) : data.total === 0 ? (
        <EmptyState title={`No ${cfg.docs.labelPlural} yet`} description={`${kind === "customer" ? "Invoices" : "Bills"} you record for this ${cfg.one} are listed here.`} />
      ) : (
        <>
          <TableWrap>
            <Table>
              <thead>
                <tr><Th>{kind === "customer" ? "Invoice no." : "Bill no."}</Th><Th>Date</Th><Th align="right">Total</Th><Th align="right">Outstanding</Th><Th>Status</Th></tr>
              </thead>
              <tbody>
                {data.items.map((d) => (
                  <tr key={d.id}>
                    <Td className="whitespace-nowrap">
                      <Link href={cfg.docs.href(d.id)} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                        {d.number ?? "Draft"}
                      </Link>
                      {d.reference_no && <span className="block text-xs text-muted">Ref: {d.reference_no}</span>}
                    </Td>
                    <Td className="whitespace-nowrap">{date(d.invoice_date)}</Td>
                    <Td align="right" num>{money(d.grand_total)}</Td>
                    <Td align="right" num>{d.status === "posted" ? money(d.outstanding) : "—"}</Td>
                    <Td>
                      <span className="inline-flex flex-wrap gap-1">
                        <StatusBadge status={d.status} />
                        {d.status === "posted" && <PaymentBadge status={d.payment_status} overdue={d.overdue} />}
                      </span>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <Pagination page={page} pageSize={DOC_PAGE} total={data.total} onPage={setPage} />
        </>
      )}
    </div>
  );
}
