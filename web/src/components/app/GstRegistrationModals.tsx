"use client";

import { useState } from "react";
import { Alert, Modal } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, patch, post } from "@/lib/api";
import { friendlyError } from "./errors";
import { FILING_TYPES, GstinLiveCheck, normaliseGstin } from "./GstinLiveCheck";
import type { GstinCheck, GstRegistration, Reference } from "./types";

const IST_TODAY = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

const TYPE_HELP: Record<string, string> = {
  regular: "Standard registration: you charge GST on sales and claim input tax credit on purchases.",
  composition: "Simplified scheme for small taxpayers: tax is paid at a fixed rate on turnover, without input tax credit.",
  sez_unit: "A unit operating inside a Special Economic Zone.",
  sez_developer: "A developer of a Special Economic Zone.",
  casual_taxable_person: "Temporary registration for occasional business in a state where you have no fixed place of business.",
  non_resident_taxable_person: "For a business based outside India that makes taxable supplies here from time to time.",
  input_service_distributor: "Distributes input tax credit on shared services to branches with the same PAN.",
  tds_deductor: "Registered only to deduct TDS under GST. The identifier does not follow the regular GSTIN pattern.",
  tcs_collector: "An e-commerce operator that collects tax at source. The identifier does not follow the regular GSTIN pattern.",
  uin_holder: "An embassy or UN body claiming a refund of GST on purchases. The identifier is not a regular GSTIN.",
};

interface ErrState { fields: Record<string, string>; general: string | null; code?: string }

function toErrState(e: unknown): ErrState {
  const f = friendlyError(e);
  if (e instanceof ApiError) {
    const { _: general, ...fields } = e.fields;
    return { fields, general: general ?? (Object.keys(fields).length ? null : f.message), code: e.code };
  }
  return { fields: {}, general: f.message };
}

// ------------------------------------------------------------------------------------------------ add
export function AddGstModal({ open, onClose, onSaved, reference }: { open: boolean; onClose: () => void; onSaved: () => void; reference: Reference }) {
  const toast = useToast();
  const [type, setType] = useState("regular");
  const [gstin, setGstin] = useState("");
  const [check, setCheck] = useState<GstinCheck | null>(null);
  const [stateCode, setStateCode] = useState("");
  const [effective, setEffective] = useState("");
  const [freq, setFreq] = useState("monthly");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ErrState>({ fields: {}, general: null });

  const types = reference.registration_types.filter((t) => t.value !== "unregistered");
  const states = [...reference.states].sort((a, b) => a.name.localeCompare(b.name));
  const needsState = !!check?.valid && !check.state_code;

  function reset() {
    setType("regular"); setGstin(""); setCheck(null); setStateCode(""); setEffective(""); setFreq("monthly"); setErr({ fields: {}, general: null });
  }
  function close() { reset(); onClose(); }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const local: Record<string, string> = {};
    if (!normaliseGstin(gstin)) local.gstin = "Enter the GSTIN.";
    if (!effective) local.effective_from = "Enter the effective date of the registration.";
    else if (effective > IST_TODAY()) local.effective_from = "The effective date cannot be in the future.";
    if (needsState && !stateCode) local.state_code = "Choose the state of registration.";
    if (Object.keys(local).length) { setErr({ fields: local, general: null }); return; }

    setBusy(true);
    setErr({ fields: {}, general: null });
    try {
      await post("/app/gst-registrations", {
        registration_type: type, gstin: normaliseGstin(gstin), effective_from: effective,
        state_code: check?.state_code ?? (stateCode || undefined), filing_frequency: FILING_TYPES.has(type) ? freq : undefined,
      });
      toast.success("GST registration added.");
      reset();
      onSaved();
    } catch (e) {
      setErr(toErrState(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open} onClose={close} size="md" title="Add GST registration"
      description="Record a GSTIN for this company. It is checked for format and check digit only."
      footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form="add-gst-form" loading={busy}>Add registration</Button></>}
    >
      <form id="add-gst-form" onSubmit={submit} noValidate className="space-y-4">
        {err.general && <Alert tone="danger">{err.general}</Alert>}
        <Select label="Registration type" required value={type} error={err.fields.registration_type}
          onChange={(e) => { setType(e.target.value); setFreq(e.target.value === "composition" ? "quarterly_qrmp" : "monthly"); }}
          hint={TYPE_HELP[type]}>
          {types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </Select>
        <div>
          <Input label="GSTIN" required value={gstin} error={err.fields.gstin} maxLength={20} autoComplete="off" spellCheck={false}
            className="[&_input]:font-mono [&_input]:uppercase" placeholder="e.g. 33ABCDE1234F1Z5"
            onChange={(e) => setGstin(e.target.value)} />
          <GstinLiveCheck gstin={gstin} registrationType={type} onResult={setCheck} />
        </div>
        {check?.valid && check.state_code && (
          <p className="rounded-md bg-canvas px-3 py-2 text-sm text-ink-soft">State of registration: <strong className="font-semibold text-ink">{check.state_name}</strong> ({check.state_code}), taken from the first two digits of the GSTIN.</p>
        )}
        {needsState && (
          <Select label="State of registration" required value={stateCode} error={err.fields.state_code} onChange={(e) => setStateCode(e.target.value)}>
            <option value="">Choose a state…</option>
            {states.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </Select>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Effective from" type="date" required value={effective} max={IST_TODAY()} error={err.fields.effective_from}
            hint="The date your registration took effect (see your certificate)." onChange={(e) => setEffective(e.target.value)} />
          {FILING_TYPES.has(type) && (
            <Select label="Filing frequency" value={freq} error={err.fields.filing_frequency} onChange={(e) => setFreq(e.target.value)}
              hint="How often you file returns.">
              {reference.filing_frequencies.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </Select>
          )}
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ edit
export function EditGstModal({ reg, onClose, onSaved, reference }: { reg: GstRegistration | null; onClose: () => void; onSaved: () => void; reference: Reference }) {
  return reg ? <EditForm key={reg.id} reg={reg} onClose={onClose} onSaved={onSaved} reference={reference} /> : null;
}

function EditForm({ reg, onClose, onSaved, reference }: { reg: GstRegistration; onClose: () => void; onSaved: () => void; reference: Reference }) {
  const toast = useToast();
  const [effective, setEffective] = useState(reg.effective_from ?? "");
  const [freq, setFreq] = useState(reg.filing_frequency ?? "monthly");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ErrState>({ fields: {}, general: null });
  const filing = FILING_TYPES.has(reg.registration_type);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (effective && effective > IST_TODAY()) { setErr({ fields: { effective_from: "The effective date cannot be in the future." }, general: null }); return; }
    setBusy(true);
    setErr({ fields: {}, general: null });
    try {
      await patch(`/app/gst-registrations/${reg.id}`, {
        effective_from: effective && effective !== reg.effective_from ? effective : undefined,
        filing_frequency: filing && freq !== reg.filing_frequency ? freq : undefined,
      });
      toast.success("GST registration updated.");
      onSaved();
    } catch (e) {
      setErr(toErrState(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open onClose={onClose} size="md" title="Edit GST registration"
      description={<span className="font-mono">{reg.gstin ?? "—"}</span>}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="edit-gst-form" loading={busy}>Save changes</Button></>}
    >
      <form id="edit-gst-form" onSubmit={submit} noValidate className="space-y-4">
        {err.general && <Alert tone="danger">{err.general}</Alert>}
        <p className="text-sm text-muted">The GSTIN, type and state can&apos;t be changed. To correct them, cancel this registration and add a new one.</p>
        <Input label="Effective from" type="date" value={effective} max={IST_TODAY()} error={err.fields.effective_from} onChange={(e) => setEffective(e.target.value)} />
        {filing ? (
          <Select label="Filing frequency" value={freq} error={err.fields.filing_frequency} onChange={(e) => setFreq(e.target.value)}>
            {reference.filing_frequencies.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </Select>
        ) : (
          <p className="text-sm text-muted">This registration type doesn&apos;t have a return filing frequency.</p>
        )}
      </form>
    </Modal>
  );
}
