import { z } from "zod";

/** Mirrors backend/app/schemas/onboarding.py::BusinessStep. The server is authoritative; this is for fast feedback. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[0-9+\-() ]{7,20}$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const PIN_RE = /^[1-9][0-9]{5}$/;
const SITE_RE = /^(https?:\/\/)?[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/\S*)?$/i;

const req = (label: string, min: number, max: number) =>
  z.string().trim().min(1, `Enter ${label}.`).min(min, `${label[0].toUpperCase()}${label.slice(1)} needs at least ${min} characters.`).max(max, `Use at most ${max} characters.`);

export const businessSchema = z.object({
  business_name: req("your business name", 2, 200),
  legal_name: req("the legal name", 2, 250),
  trade_name: z.string().trim().max(250, "Use at most 250 characters."),
  business_type: z.string().min(1, "Choose how your business is constituted."),
  industry: z.string().min(1, "Choose your industry."),
  description: z.string().trim().max(500, "Use at most 500 characters."),
  state_code: z.string().min(1, "Choose your state or union territory."),
  district: req("the district", 2, 100),
  city: req("the city or town", 2, 100),
  address_line1: req("the address", 3, 200),
  address_line2: z.string().trim().max(200, "Use at most 200 characters."),
  pin_code: z.string().trim().regex(PIN_RE, "Enter a valid 6-digit PIN code, like 600001."),
  business_email: z.string().trim().min(1, "Enter a business email address.").refine((v) => EMAIL_RE.test(v), "Enter a valid email address."),
  business_phone: z.string().trim().min(1, "Enter a business phone number.").regex(PHONE_RE, "Enter a valid phone number (digits, spaces, + - and brackets)."),
  website: z.string().trim().refine((v) => v === "" || SITE_RE.test(v), "Enter a valid website address, like www.example.com."),
  pan: z.string().trim().refine((v) => v === "" || PAN_RE.test(v.replace(/\s+/g, "").toUpperCase()), "A PAN has 10 characters, like ABCDE1234F."),
  fy_start_month: z.string().min(1),
  base_currency: z.string().min(1, "Choose a currency."),
  language: z.string().min(1, "Choose a language."),
  timezone: z.string().min(1, "Choose a time zone."),
});
export type BusinessValues = z.infer<typeof businessSchema>;

/** Field order as rendered (used to focus the first invalid input). */
export const BUSINESS_FIELDS = [
  "business_name", "legal_name", "trade_name", "business_type", "industry", "description", "state_code", "district", "city",
  "address_line1", "address_line2", "pin_code", "business_email", "business_phone", "website", "pan",
  "fy_start_month", "base_currency", "language", "timezone",
] as const;

type Saved = Record<string, unknown> | null | undefined;
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);

export function businessDefaults(saved: Saved, user: { email: string; mobile: string | null }): BusinessValues {
  return {
    business_name: str(saved?.business_name),
    legal_name: str(saved?.legal_name),
    trade_name: str(saved?.trade_name),
    business_type: str(saved?.business_type),
    industry: str(saved?.industry),
    description: str(saved?.description),
    state_code: str(saved?.state_code),
    district: str(saved?.district),
    city: str(saved?.city),
    address_line1: str(saved?.address_line1),
    address_line2: str(saved?.address_line2),
    pin_code: str(saved?.pin_code),
    business_email: str(saved?.business_email, saved ? "" : user.email),
    business_phone: str(saved?.business_phone, saved ? "" : (user.mobile ?? "")),
    website: str(saved?.website),
    pan: str(saved?.pan),
    fy_start_month: typeof saved?.fy_start_month === "number" ? String(saved.fy_start_month) : "4",
    base_currency: str(saved?.base_currency, "INR"),
    language: str(saved?.language, "en"),
    timezone: str(saved?.timezone, "Asia/Kolkata"),
  };
}

const orNull = (v: string) => (v.trim() === "" ? null : v.trim());

/** Exactly the body PUT /onboarding/steps/business expects. */
export function businessPayload(v: BusinessValues) {
  return {
    business_name: v.business_name.trim(),
    legal_name: v.legal_name.trim(),
    trade_name: orNull(v.trade_name),
    business_type: v.business_type,
    industry: v.industry,
    description: orNull(v.description),
    country: "IN",
    state_code: v.state_code,
    district: v.district.trim(),
    city: v.city.trim(),
    address_line1: v.address_line1.trim(),
    address_line2: orNull(v.address_line2),
    pin_code: v.pin_code.trim(),
    business_email: v.business_email.trim(),
    business_phone: v.business_phone.trim(),
    website: orNull(v.website),
    pan: v.pan.trim() === "" ? null : v.pan.replace(/\s+/g, "").toUpperCase(),
    fy_start_month: Number(v.fy_start_month),
    base_currency: v.base_currency,
    language: v.language,
    timezone: v.timezone,
  };
}
