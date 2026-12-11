"use client";

import { useEffect, useState } from "react";
import { useReference } from "@/components/app/helpers";
import { friendlyError } from "@/components/app/errors";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Alert, Modal } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, post } from "@/lib/api";
import { invalidate } from "@/components/app/workspace";
import { GST_TREATMENT_LABEL, type GstTreatment, type Party } from "@/lib/books/types";
import { friendlyFieldMessage } from "./fmt";

const FIELDS = ["name", "gst_treatment", "gstin", "state_code", "phone"] as const;

/**
 * Minimal "add a customer / supplier" form opened from the party picker, so an invoice does not have to be abandoned to create
 * one. The full party form (address, credit terms, opening balance) lives on the Customers / Suppliers screens.
 */
export function QuickPartyModal({
  kind, open, onClose, onCreated,
}: { kind: "customer" | "supplier"; open: boolean; onClose: () => void; onCreated: (p: Party) => void }) {
  const toast = useToast();
  const { ref } = useReference();
  const [name, setName] = useState("");
  const [treatment, setTreatment] = useState<GstTreatment>("unregistered");
  const [gstin, setGstin] = useState("");
  const [state, setState] = useState("");
  const [phone, setPhone] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const label = kind === "customer" ? "customer" : "supplier";
  const needsGstin = treatment === "registered" || treatment === "composition";

  useEffect(() => {
    if (open) { setName(""); setTreatment("unregistered"); setGstin(""); setState(""); setPhone(""); setErrors({}); setGeneral(null); }
  }, [open]);

  async function save() {
    const local: Record<string, string> = {};
    if (name.trim().length < 2) local.name = "Enter the name (at least 2 characters).";
    if (needsGstin && !gstin.trim()) local.gstin = "Enter the GSTIN, or choose Unregistered if there is none.";
    setErrors(local);
    setGeneral(null);
    if (Object.keys(local).length) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = { kind, name: name.trim(), gst_treatment: treatment };
      if (needsGstin) body.gstin = gstin.replace(/\s+/g, "").toUpperCase();
      if (state) body.state_code = state;
      if (phone.trim()) body.phone = phone.trim();
      const created = await post<Party>(kind === "customer" ? "/app/customers" : "/app/suppliers", body);
      void invalidate("/app/customers", "/app/suppliers", "/app/ledgers");
      toast.success(`${created.name} added.`);
      onCreated(created);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const mine: Record<string, string> = {};
        const rest: string[] = [];
        for (const [k, v] of Object.entries(e.fields)) {
          if ((FIELDS as readonly string[]).includes(k)) mine[k] = friendlyFieldMessage(k, v); else rest.push(friendlyFieldMessage(k, v));
        }
        setErrors(mine);
        if (rest.length) setGeneral(rest.join(" "));
        if (!Object.keys(mine).length && !rest.length) setGeneral(e.message);
      } else {
        setGeneral(friendlyError(e).message);
      }
    } finally {
      setSaving(false);
    }
  }

  const states = ref ? [...ref.states].sort((a, b) => a.name.localeCompare(b.name)) : [];

  return (
    <Modal
      open={open} onClose={onClose} title={`Add a new ${label}`} description="Only the essentials. You can add the address, credit terms and more later."
      footer={<><Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button><Button loading={saving} onClick={() => void save()}>{`Add ${label}`}</Button></>}
    >
      <form onSubmit={(ev) => { ev.preventDefault(); void save(); }} className="space-y-3" noValidate>
        {general && <Alert tone="danger" title={`The ${label} could not be added`}>{general}</Alert>}
        <Input label="Name" required autoFocus maxLength={200} value={name} onChange={(ev) => setName(ev.target.value)} error={errors.name} />
        <Select label="GST treatment" value={treatment} onChange={(ev) => setTreatment(ev.target.value as GstTreatment)} error={errors.gst_treatment}>
          {(Object.keys(GST_TREATMENT_LABEL) as GstTreatment[]).map((t) => <option key={t} value={t}>{GST_TREATMENT_LABEL[t]}</option>)}
        </Select>
        {needsGstin && (
          <Input
            label="GSTIN" required value={gstin} maxLength={15} autoComplete="off" onChange={(ev) => setGstin(ev.target.value.toUpperCase())} error={errors.gstin}
            hint="Checked for format and check digit only. It is not confirmed against the GST portal."
          />
        )}
        <Select
          label="State" value={state} onChange={(ev) => setState(ev.target.value)} error={errors.state_code}
          hint={needsGstin ? "Optional: the state is taken from the GSTIN." : kind === "customer" ? "Used as the place of supply. If left empty, sales are treated as within your own state." : undefined}
        >
          <option value="">{needsGstin ? "From the GSTIN" : "Not set"}</option>
          {states.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </Select>
        <Input label="Phone" type="tel" value={phone} maxLength={32} onChange={(ev) => setPhone(ev.target.value)} error={errors.phone} />
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
