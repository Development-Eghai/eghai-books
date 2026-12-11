import { z } from "zod";

/** Mirrors backend/app/schemas/onboarding.py::GstStep / GstRegistrationInput. The server is authoritative. */
export const MAX_REGISTRATIONS = 10;

/** Registration types whose identifier is not a regular GSTIN: only a relaxed structure check applies (see backend RELAXED_TYPES). */
export const RELAXED_TYPES = new Set(["tds_deductor", "tcs_collector", "uin_holder"]);
/** Types that file periodic GST returns, so a filing frequency makes sense. */
export const FILING_TYPES = new Set(["regular", "composition", "sez_unit", "sez_developer", "casual_taxable_person", "non_resident_taxable_person"]);

export const normaliseGstin = (v: string) => v.replace(/\s+/g, "").toUpperCase();

export function todayIso(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function defaultFrequency(type: string): string {
  if (type === "composition") return "quarterly_qrmp";
  return FILING_TYPES.has(type) ? "monthly" : "";
}

const registration = z.object({
  registration_type: z.string().min(1, "Choose a registration type."),
  gstin: z.string().trim().min(1, "Enter the GSTIN.").refine((v) => normaliseGstin(v).length === 15, "A GSTIN has exactly 15 characters."),
  state_code: z.string().min(1, "Choose the state of registration."),
  effective_from: z.string().min(1, "Enter the date your registration became effective.").refine((v) => v <= todayIso(), "The effective date cannot be in the future."),
  filing_frequency: z.string(),
});

export const gstSchema = z
  .object({
    registered: z.string().refine((v): boolean => v === "yes" || v === "no", "Choose Yes or No."),
    registrations: z.array(registration).max(MAX_REGISTRATIONS, `You can add up to ${MAX_REGISTRATIONS} registrations.`),
  })
  .superRefine((v, ctx) => {
    if (v.registered !== "yes") return;
    if (v.registrations.length === 0) {
      ctx.addIssue({ code: "custom", path: ["registrations"], message: "Add at least one GST registration, or choose No." });
      return;
    }
    const seen = new Set<string>();
    v.registrations.forEach((r, i) => {
      const g = normaliseGstin(r.gstin);
      if (g.length === 15 && seen.has(g)) ctx.addIssue({ code: "custom", path: ["registrations", i, "gstin"], message: "This GSTIN is entered twice." });
      seen.add(g);
    });
  });
export type GstValues = z.infer<typeof gstSchema>;
export type RegistrationValues = GstValues["registrations"][number];

export const emptyRegistration = (): RegistrationValues => ({
  registration_type: "regular", gstin: "", state_code: "", effective_from: "", filing_frequency: "monthly",
});

type Saved = Record<string, unknown> | null | undefined;
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function gstDefaults(saved: Saved): GstValues {
  if (!saved) return { registered: "", registrations: [] };
  const regs = Array.isArray(saved.registrations) ? (saved.registrations as Record<string, unknown>[]) : [];
  return {
    registered: saved.registered === true ? "yes" : "no",
    registrations: saved.registered === true
      ? regs.map((r) => ({
          registration_type: str(r.registration_type) || "regular", gstin: str(r.gstin), state_code: str(r.state_code),
          effective_from: str(r.effective_from), filing_frequency: str(r.filing_frequency),
        }))
      : [],
  };
}

/** Exactly the body PUT /onboarding/steps/gst expects. */
export function gstPayload(v: GstValues) {
  if (v.registered !== "yes") return { registered: false, registrations: [] };
  return {
    registered: true,
    registrations: v.registrations.map((r) => ({
      registration_type: r.registration_type,
      gstin: normaliseGstin(r.gstin),
      state_code: r.state_code || null,
      effective_from: r.effective_from,
      filing_frequency: FILING_TYPES.has(r.registration_type) && r.filing_frequency ? r.filing_frequency : null,
    })),
  };
}
