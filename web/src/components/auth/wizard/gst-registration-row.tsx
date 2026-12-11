"use client";

import { AlertTriangle, Trash2 } from "lucide-react";
import { useEffect } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { GstinCheck, type GstinCheckResult } from "./gstin-check";
import { FILING_TYPES, defaultFrequency, normaliseGstin, todayIso, type GstValues } from "./gst-schema";
import type { Reference } from "./types";

/** Plain-language help for each registration type (shown under the type selector). */
const TYPE_HELP: Record<string, string> = {
  regular: "The standard registration: you charge GST on sales and claim input tax credit on purchases.",
  composition: "A simplified scheme for small taxpayers: tax is paid at a fixed rate on turnover. Composition taxpayers cannot collect GST separately on invoices or claim input tax credit.",
  sez_unit: "A unit operating inside a Special Economic Zone.",
  sez_developer: "A developer of a Special Economic Zone.",
  casual_taxable_person: "A temporary registration for occasional business in a state where you have no fixed place of business.",
  non_resident_taxable_person: "For a business based outside India that makes taxable supplies here from time to time.",
  input_service_distributor: "Used to distribute input tax credit on shared services to branches that have the same PAN.",
  tds_deductor: "Registered only to deduct TDS under GST. This identifier does not follow the regular GSTIN pattern.",
  tcs_collector: "An e-commerce operator that collects tax at source. This identifier does not follow the regular GSTIN pattern.",
  uin_holder: "An embassy or UN body that claims a refund of GST on its purchases. The identifier is not a regular GSTIN.",
};

interface Props {
  index: number;
  rowId: string;
  reference: Reference;
  canRemove: boolean;
  disabled: boolean;
  onRemove: () => void;
  onCheck: (rowId: string, result: GstinCheckResult | null) => void;
}

export function GstRegistrationRow({ index, rowId, reference, canRemove, disabled, onRemove, onCheck }: Props) {
  const { register, setValue, control, formState: { errors } } = useFormContext<GstValues>();
  const row = useWatch({ control, name: `registrations.${index}` });
  const rowErrors = errors.registrations?.[index];
  const type = row?.registration_type ?? "";
  const gstin = normaliseGstin(row?.gstin ?? "");
  const prefix = gstin.slice(0, 2);
  const prefixState = reference.states.find((s) => s.code === prefix);
  const stateMismatch = !!prefixState && !!row?.state_code && row.state_code !== prefixState.code;

  // The first two digits of a GSTIN are the state code: fill the state in (the user may still change it).
  useEffect(() => {
    if (prefixState) setValue(`registrations.${index}.state_code`, prefixState.code, { shouldValidate: false });
  }, [prefixState, index, setValue]);

  const types = reference.registration_types.filter((t) => t.value !== "unregistered");
  const states = [...reference.states].sort((a, b) => a.name.localeCompare(b.name));
  const typeField = register(`registrations.${index}.registration_type`, {
    onChange: (e) => setValue(`registrations.${index}.filing_frequency`, defaultFrequency(e.target.value)),
  });
  const base = `gst-${rowId}`;

  return (
    <div className="rounded-lg border border-line bg-white p-4" role="group" aria-label={`GST registration ${index + 1}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">Registration {index + 1}</h3>
        {canRemove && (
          <Button variant="ghost" size="sm" onClick={onRemove} disabled={disabled} icon={<Trash2 className="h-4 w-4" aria-hidden="true" />} aria-label={`Remove registration ${index + 1}`}>
            Remove
          </Button>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Select
            id={`${base}-type`} label="Registration type" required disabled={disabled} error={rowErrors?.registration_type?.message}
            hint={TYPE_HELP[type]} {...typeField}
          >
            {types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </div>
        <div>
          <Input
            id={`${base}-gstin`} label="GSTIN" required disabled={disabled} maxLength={20} placeholder="22AAAAA0000A1Z5"
            autoCapitalize="characters" autoComplete="off" spellCheck={false} className="num"
            error={rowErrors?.gstin?.message} {...register(`registrations.${index}.gstin`)}
          />
          <GstinCheck gstin={gstin} registrationType={type} onResult={(r) => onCheck(rowId, r)} />
        </div>
        <div>
          <Select
            id={`${base}-state`} label="State of registration" required disabled={disabled} error={rowErrors?.state_code?.message}
            hint="Filled in from the first two digits of the GSTIN." {...register(`registrations.${index}.state_code`)}
          >
            <option value="">Select…</option>
            {states.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
          </Select>
          {stateMismatch && prefixState && (
            <p className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-warn-600" role="alert">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              This state does not match the GSTIN, which starts with {prefixState.code} ({prefixState.name}). It will not be accepted.
            </p>
          )}
        </div>
        <Input
          id={`${base}-date`} type="date" label="Effective date" required disabled={disabled} max={todayIso()}
          hint="The date your registration took effect, as on the GST certificate." error={rowErrors?.effective_from?.message}
          {...register(`registrations.${index}.effective_from`)}
        />
        {FILING_TYPES.has(type) && (
          <Select
            id={`${base}-freq`} label="Return filing frequency" disabled={disabled} error={rowErrors?.filing_frequency?.message}
            hint={type === "composition" ? "Composition taxpayers file their statement quarterly." : "Monthly is the default. QRMP lets eligible small taxpayers file quarterly."}
            {...register(`registrations.${index}.filing_frequency`)}
          >
            {reference.filing_frequencies.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </Select>
        )}
      </div>
    </div>
  );
}
