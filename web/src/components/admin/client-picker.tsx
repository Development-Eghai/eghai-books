"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/form";
import { Skeleton, useDebounced } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import type { Paged } from "@/lib/types";
import type { ClientRow } from "./types";

export interface PickedClient { id: string; name: string; code: string }

/** Search-as-you-type client chooser (GET /admin/clients?q=). */
export function ClientPicker({
  value, onChange, label = "Client", error, required, hint,
}: { value: PickedClient | null; onChange: (c: PickedClient | null) => void; label?: string; error?: string; required?: boolean; hint?: string }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 300);
  const { data, isLoading, error: err } = useApi<Paged<ClientRow>>(dq.length >= 2 && !value ? "/admin/clients" : null, {
    admin: true, params: { q: dq, page_size: 8, sort: "name" },
  });

  if (value) {
    return (
      <div>
        <p className="mb-1.5 text-sm font-medium text-ink">{label}{required && <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>}</p>
        <div className="flex items-center justify-between gap-2 rounded-md border border-brand-200 bg-brand-50 px-3 py-2 text-sm">
          <span><span className="font-medium text-ink">{value.name}</span> <span className="num text-muted">· {value.code}</span></span>
          <button type="button" onClick={() => { onChange(null); setQ(""); }} aria-label="Choose a different client" className="rounded p-1 text-muted hover:bg-white hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>
        {error && <p role="alert" className="mt-1 text-xs font-medium text-danger-600">{error}</p>}
      </div>
    );
  }

  return (
    <div>
      <Input
        label={label} required={required} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off"
        placeholder="Search by name, email, phone, client code or GSTIN" error={error} hint={hint ?? "Type at least 2 characters."}
      />
      {dq.length >= 2 && (
        <div className="mt-2 overflow-hidden rounded-md border border-line" role="listbox" aria-label="Matching clients">
          {isLoading && <div className="space-y-2 p-3"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>}
          {err && <p className="p-3 text-sm text-danger-700">{err.status === 403 ? "You do not have permission to search clients." : err.message}</p>}
          {data && data.items.length === 0 && <p className="p-3 text-sm text-muted">No client matches “{dq}”.</p>}
          {data?.items.map((c) => (
            <button
              key={c.id} type="button" role="option" aria-selected={false}
              onClick={() => onChange({ id: c.id, name: c.business_name, code: c.client_code })}
              className="flex w-full items-center justify-between gap-3 border-b border-line-soft px-3 py-2 text-left text-sm last:border-b-0 hover:bg-canvas focus:bg-canvas focus:outline-none"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium text-ink">{c.business_name}</span>
                <span className="block truncate text-xs text-muted">{c.owner_name} · {c.email}</span>
              </span>
              <span className="num shrink-0 text-xs text-muted">{c.client_code}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
