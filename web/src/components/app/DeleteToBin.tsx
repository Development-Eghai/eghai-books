"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, ConfirmDialog } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, del } from "@/lib/api";
import { friendlyError, useReportError } from "./errors";

/**
 * "Delete" for a record that goes to the Recycle Bin. The server decides whether it may be deleted (a record that is used
 * stays, with the reason shown here); after a delete it can be restored from Settings > Recycle Bin for 30 days.
 */
export function DeleteToBin({
  path, noun, name, onDeleted, disabled, title, children,
}: {
  /** API path of the record, e.g. /app/items/<id>. */
  path: string;
  /** "product", "ledger", "quotation"... */
  noun: string;
  name: string;
  onDeleted: () => void | Promise<void>;
  disabled?: boolean;
  title?: string;
  /** Extra sentence(s) for the confirmation. */
  children?: React.ReactNode;
}) {
  const toast = useToast();
  const report = useReportError();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await del(path);
      toast.success(`${name} moved to the Recycle Bin.`);
      setOpen(false);
      await onDeleted();
    } catch (e) {
      setError(friendlyError(e).message);
      if (!(e instanceof ApiError && e.status === 409)) report(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="secondary" icon={<Trash2 size={15} aria-hidden />} disabled={disabled} title={title}
        onClick={() => { setError(null); setOpen(true); }}>
        Delete
      </Button>
      <ConfirmDialog
        open={open} tone="danger" title={`Delete this ${noun}?`} confirmLabel={`Delete ${noun}`} loading={busy}
        message={
          <div className="space-y-3">
            <p><strong className="text-ink">{name}</strong> moves to the Recycle Bin. It can be restored from Settings → Recycle Bin for 30 days, then it is removed for good.</p>
            {children}
            {error && <Alert tone="danger">{error}</Alert>}
          </div>
        }
        onConfirm={() => void run()} onCancel={() => setOpen(false)}
      />
    </>
  );
}
