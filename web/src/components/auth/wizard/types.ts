/** Shapes of GET /public/reference (backend/app/api/public.py) and wizard step metadata. */

export interface Reference {
  states: { code: string; name: string; short_code: string }[];
  constitutions: string[];
  industries: string[];
  registration_types: { value: string; label: string }[];
  filing_frequencies: { value: string; label: string }[];
  currencies: string[];
  languages: { value: string; label: string }[];
  timezones: string[];
  months: string[];
  countries: { code: string; name: string }[];
}

export const WIZARD_STEPS = [
  { key: "account", label: "Create account", hint: "Your sign-in details" },
  { key: "verify", label: "Verify email", hint: "Confirm it is you" },
  { key: "business", label: "Business", hint: "Name, address, year" },
  { key: "gst", label: "GST", hint: "Registration details" },
  { key: "preferences", label: "Preferences", hint: "How you work" },
  { key: "plan", label: "Plan", hint: "Pick a starting plan" },
  { key: "review", label: "Review & create", hint: "Check and finish" },
] as const;

export type WizardStepKey = (typeof WIZARD_STEPS)[number]["key"];
/** Steps that are saved through PUT /onboarding/steps/{step}. */
export type SavedStepKey = "business" | "gst" | "preferences" | "plan";

export const stepIndex = (k: WizardStepKey) => WIZARD_STEPS.findIndex((s) => s.key === k);
export const stepLabel = (k: WizardStepKey) => WIZARD_STEPS[stepIndex(k)].label;

export const SAVED_STEPS: SavedStepKey[] = ["business", "gst", "preferences", "plan"];
