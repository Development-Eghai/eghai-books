/**
 * The facts about the business that runs eGhai Books, used by every legal page. Fill these in once; they are
 * deliberately not invented. Lines whose details are empty are simply left out of the pages.
 */
export const LEGAL_ENTITY = {
  /** Registered legal name, e.g. "XYZ Technologies Private Limited" (as on the certificate of incorporation / GST). */
  legalName: "",
  /** Brand the service is offered under. */
  brand: "eGhai | ஈகை",
  /** Registered office address, one line. */
  address: "",
  /** CIN / LLPIN / GSTIN to show, optional. */
  registration: "",
  /** Address for legal notices and privacy requests. */
  email: "",
  /** Grievance Officer (IT Act 2000 / IT Rules and DPDP Act 2023): a named person, email and phone. */
  grievanceName: "",
  grievanceEmail: "",
  grievancePhone: "",
  /** City whose courts have jurisdiction and where any arbitration is seated, e.g. "Chennai". */
  city: "",
  /** Where customer data is hosted, e.g. "India (AWS Mumbai region)". Leave empty until the hosting is chosen. */
  dataLocation: "",
  /** Set to true only once encrypted backups (deploy/backup.sh) are actually running in production. */
  backupsRunning: false,
};

/** The effective date and version of the current legal text (bump both when the text changes). */
export const LEGAL_EFFECTIVE = { iso: "2026-12-10", label: "10 December 2026", version: "1.0" };

/** "<legal name> ("eGhai")" or the brand alone while the legal name is not filled in. */
export const OPERATOR = LEGAL_ENTITY.legalName.trim()
  ? `${LEGAL_ENTITY.legalName}, offering the service under the brand ${LEGAL_ENTITY.brand}`
  : LEGAL_ENTITY.brand;

export const NOTICE_EMAIL = LEGAL_ENTITY.email.trim() || "the contact form on this website";
export const COURTS_CITY = LEGAL_ENTITY.city.trim() || "the city of eGhai's registered office";

/** Contact lines for the grievance / contact section of each page (only the details that are filled in). */
export function contactLines(): string[] {
  const e = LEGAL_ENTITY;
  const lines = [
    e.grievanceName.trim() ? `Grievance Officer: ${e.grievanceName}${e.grievanceEmail.trim() ? `, email ${e.grievanceEmail}` : ""}${e.grievancePhone.trim() ? `, phone ${e.grievancePhone}` : ""}.` : "",
    e.legalName.trim() ? `Operator: ${e.legalName}${e.registration.trim() ? ` (${e.registration})` : ""}.` : "",
    e.address.trim() ? `Registered office: ${e.address}.` : "",
    e.email.trim()
      ? `General and legal enquiries: ${e.email}. You can also use the contact form on this website.`
      : "For questions, requests or complaints, use the contact form on this website.",
  ];
  return lines.filter(Boolean);
}
