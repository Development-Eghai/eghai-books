"use client";

import Link from "next/link";
import { useState } from "react";
import { Copy, KeyRound, Lock, Plus } from "lucide-react";
import { Alert, Badge, Card, CardHeader, ConfirmDialog, EmptyState, Modal, PageHeader, Skeleton, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, RadioGroup, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, useApi } from "@/lib/api";
import { date, dateTime } from "@/lib/format";
import { ErrorState, friendlyError } from "./errors";
import { copyText } from "./helpers";
import { useWorkspace } from "./workspace";

interface ApiKey {
  id: string; name: string; prefix: string; scope: "read" | "read_write"; scope_label: string; status: "active" | "expired" | "revoked";
  company: string | null; created_by: string | null; created_at: string | null; expires_at: string | null; last_used_at: string | null;
}
interface KeyList { items: ApiKey[]; available: boolean; rate_limit_per_minute: number }

const STATUS_TONE = { active: "success", expired: "warning", revoked: "neutral" } as const;

/** Settings → API keys: keys that let other programs (shop, POS, spreadsheet, automation) use the public API. */
export function ApiKeysPage() {
  const toast = useToast();
  const { ws, can, canEdit } = useWorkspace();
  const list = useApi<KeyList>("/app/api-keys");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"read" | "read_write">("read");
  const [expiry, setExpiry] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<(ApiKey & { key: string }) | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const writable = canEdit("company:edit");

  function openCreate() { setName(""); setScope("read"); setExpiry(""); setFields({}); setError(null); setCreating(true); }

  async function create() {
    setBusy(true); setFields({}); setError(null);
    try {
      const k = await post<ApiKey & { key: string }>("/app/api-keys", { name: name.trim(), scope, expires_in_days: expiry ? Number(expiry) : null });
      setCreating(false); setShown(k); void list.mutate();
    } catch (e) {
      if (e instanceof ApiError && e.fields && Object.keys(e.fields).length) setFields(e.fields);
      else setError(friendlyError(e).message);
    } finally { setBusy(false); }
  }

  async function revoke() {
    if (!revoking) return;
    setBusy(true);
    try {
      await post(`/app/api-keys/${revoking.id}/revoke`);
      toast.success(`“${revoking.name}” is revoked. Programs using it stop working at once.`);
      setRevoking(null); void list.mutate();
    } catch (e) { toast.error(friendlyError(e).message); } finally { setBusy(false); }
  }

  const header = (
    <PageHeader title="API keys" description="Let other programs, such as your online shop, a POS app or a spreadsheet, read and add data in eGhai Books."
      actions={list.data?.available && writable ? <Button icon={<Plus size={16} aria-hidden />} onClick={openCreate}>Create API key</Button> : undefined} />
  );

  if (list.error) return <>{header}<ErrorState error={list.error} onRetry={() => void list.mutate()} title="We couldn't load your API keys" /></>;
  if (!list.data) return <>{header}<Skeleton className="h-48" /></>;
  const { items, available, rate_limit_per_minute: rate } = list.data;

  return (
    <>
      {header}
      {!available && (
        <Card className="mb-4">
          <div className="flex items-start gap-3">
            <Lock size={20} className="mt-0.5 shrink-0 text-muted" aria-hidden />
            <div>
              <h2 className="text-base font-semibold text-ink">API access is not included in your plan</h2>
              <p className="mt-1 text-sm text-muted">Ask eGhai to add API access to your subscription. Any keys created earlier stay listed below so you can revoke them.</p>
              <ButtonLink href="/app/settings/subscription" variant="secondary" size="sm" className="mt-3">View your subscription</ButtonLink>
            </div>
          </div>
        </Card>
      )}

      <Card className="mb-4">
        <CardHeader title="How it works" />
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-soft">
          <li>Create a key for the program that will connect, and choose <strong>Read only</strong> or <strong>Read and write</strong>.</li>
          <li>Copy the key into that program. It is shown <strong>only once</strong>; eGhai Books keeps only a fingerprint of it.</li>
          <li>The program sends it with every request. A key works with one company ({ws.company?.name ?? "the company you have open"} for new keys), acts with your permissions, and is limited to {rate} requests a minute.</li>
        </ol>
        <p className="mt-3 text-sm">
          <Link href="/developers" target="_blank" className="font-semibold text-brand-700 underline-offset-2 hover:underline">Read the developer guide</Link>
          <span className="text-muted"> for examples you can copy, every endpoint and the error codes.</span>
        </p>
      </Card>

      {items.length === 0 ? (
        <EmptyState icon={<KeyRound size={28} aria-hidden />} title="No API keys yet"
          description={available ? "Create a key when you are ready to connect another program." : "Keys can be created once API access is part of your plan."} />
      ) : (
        <Card padded={false}>
          <TableWrap>
            <Table>
              <thead><tr><Th>Name</Th><Th>Key</Th><Th>Access</Th><Th>Company</Th><Th>Last used</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>
                {items.map((k) => (
                  <tr key={k.id}>
                    <Td><span className="font-medium text-ink">{k.name}</span><span className="block text-xs text-muted">Created {date(k.created_at)}{k.created_by ? ` by ${k.created_by}` : ""}</span></Td>
                    <Td><code className="font-mono text-xs">{k.prefix}…</code></Td>
                    <Td>{k.scope_label}</Td>
                    <Td>{k.company ?? "—"}</Td>
                    <Td>{k.last_used_at ? dateTime(k.last_used_at) : "Never"}{k.expires_at && <span className="block text-xs text-muted">Expires {date(k.expires_at)}</span>}</Td>
                    <Td><Badge tone={STATUS_TONE[k.status]}>{k.status === "active" ? "Active" : k.status === "expired" ? "Expired" : "Revoked"}</Badge></Td>
                    <Td align="right">{k.status !== "revoked" && can("company:edit") && (
                      <Button size="sm" variant="ghost" onClick={() => setRevoking(k)}>Revoke</Button>
                    )}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Card>
      )}

      <Modal open={creating} onClose={() => setCreating(false)} title="Create API key" description={`For ${ws.company?.name ?? "this company"}.`}
        footer={<><Button variant="secondary" onClick={() => setCreating(false)}>Cancel</Button><Button onClick={() => void create()} loading={busy}>Create key</Button></>}>
        {error && <Alert tone="danger" className="mb-3">{error}</Alert>}
        <div className="space-y-4">
          <Input label="Name" required value={name} maxLength={80} placeholder="Online shop sync" error={fields.name}
            hint="Which program or person will use it, so you recognise it later." onChange={(e) => setName(e.target.value)} />
          <RadioGroup name="scope" label="Access" value={scope} onChange={setScope} error={fields.scope} options={[
            { value: "read", label: "Read only", hint: "See products, stock, customers, invoices and receipts." },
            { value: "read_write", label: "Read and write", hint: "Also create products, customers, invoices, bills, receipts and payments." },
          ]} />
          <Select label="Expires" value={expiry} onChange={(e) => setExpiry(e.target.value)} hint="You can revoke a key at any time, whatever you choose here.">
            <option value="">Never</option><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In 1 year</option>
          </Select>
        </div>
      </Modal>

      <Modal open={!!shown} onClose={() => setShown(null)} title="Copy your API key now"
        footer={<Button onClick={() => setShown(null)}>I have copied it</Button>}>
        {shown && (
          <>
            <Alert tone="warning" className="mb-3">This is the only time the full key is shown. Store it safely, like a password. Never put it in a web page or share it in chat.</Alert>
            <div className="flex items-center gap-2 rounded-md border border-line bg-canvas p-2">
              <code className="min-w-0 flex-1 break-all font-mono text-sm text-ink" data-testid="new-api-key">{shown.key}</code>
              <Button size="sm" variant="secondary" icon={<Copy size={14} aria-hidden />}
                onClick={async () => { if (await copyText(shown.key)) toast.success("Key copied."); else toast.error("Your browser did not allow copying. Select the key and copy it."); }}>Copy</Button>
            </div>
            <p className="mt-3 text-sm text-muted">{shown.name} · {shown.scope_label} · {shown.company}</p>
          </>
        )}
      </Modal>

      <ConfirmDialog open={!!revoking} title="Revoke this key?" tone="danger" confirmLabel="Revoke key" loading={busy} onCancel={() => setRevoking(null)} onConfirm={() => void revoke()}
        message={<>Programs using <strong>{revoking?.name}</strong> ({revoking?.prefix}…) will stop working immediately. This cannot be undone; you can create a new key instead.</>} />
    </>
  );
}
