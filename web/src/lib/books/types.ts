/**
 * Types for the books API (customers, suppliers, items, ledgers, invoices, vouchers, reports).
 * They mirror the dicts returned by backend/app/services/{masters,invoices,settlements,reports,dashboard}.py.
 *
 * RULES: every amount, rate and quantity is a STRING in JSON ("2360.00"). Format it with `money()` for display; NEVER
 * do arithmetic on it in the browser. Totals and tax come from the server (use the /preview endpoints for live figures).
 */

export type DrCr = { amount: string; side: "Dr" | "Cr" };
export type Page<T> = { items: T[]; total: number };

export type GstTreatment = "registered" | "unregistered" | "composition" | "consumer";

export interface Party {
  id: string;
  kind: "customer" | "supplier";
  name: string;
  ledger_id: string;
  gst_treatment: GstTreatment;
  gstin: string | null;
  pan: string | null;
  state_code: string | null;
  state_name: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  pin_code: string | null;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  credit_period_days: number | null;
  credit_limit: string | null;
  notes: string | null;
  is_active: boolean;
  /** Closing balance of the party's ledger. Customer: Dr = they owe you. Supplier: Cr = you owe them. */
  balance: DrCr | null;
  /** Only on the detail endpoint. */
  opening_balance?: { amount: string; side: "Dr" | "Cr" };
}

export interface Item {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  kind: "product" | "service";
  hsn_sac: string | null;
  unit: string;
  gst_rate: string;
  sale_price: string;
  purchase_price: string;
  price_includes_tax: boolean;
  description: string | null;
  is_active: boolean;
  reorder_level?: string | null;
  stock_group_id?: string | null;
  /** list endpoint only: quantity on hand (products), null for services */
  stock_qty?: string | null;
  /** list endpoint only: the product's stock group path, e.g. "Electronics › Mobiles" */
  stock_group?: string | null;
}

/** A stock group; `parent_id` null = directly under Primary (the top level). */
export interface StockGroup { id: string; name: string; path: string; parent_id: string | null; item_count: number; child_count: number }
export interface StockGroupList { items: StockGroup[]; ungrouped_count: number }

export interface Unit { symbol: string; name: string; uqc: string; decimals: number }

export interface AccountGroup {
  id: string;
  name: string;
  parent_id: string | null;
  nature: "asset" | "liability" | "income" | "expense" | "equity";
  affects_gross_profit: boolean;
  is_system: boolean;
}

export interface Ledger {
  id: string;
  name: string;
  group: { id: string; name: string; nature: AccountGroup["nature"] };
  system_key: string | null;
  is_system: boolean;
  is_party_ledger: boolean;
  /** Set when the ledger belongs to a customer / supplier. */
  party_id: string | null;
  party_kind: "customer" | "supplier" | null;
  is_active: boolean;
  opening_balance: string;
  opening_dr_cr: "Dr" | "Cr";
  bank_details: { bank_name?: string; account_number?: string; ifsc?: string; branch?: string };
  balance: DrCr | null;
}

export interface FinancialYear { id: string; label: string; starts_on: string; ends_on: string; status: "open" | "closed" }

// ------------------------------------------------------------------------------------------------ documents
export type DocDirection = "sale" | "purchase";
export type DocStatus = "draft" | "posted" | "cancelled";

export interface DocumentSummary {
  id: string;
  direction: DocDirection;
  status: DocStatus;
  document_type: "tax_invoice" | "bill_of_supply";
  number: string | null;
  reference_no: string | null;
  invoice_date: string;
  due_date: string | null;
  party_id: string;
  party_name: string | null;
  taxable_total: string;
  tax_total: string;
  grand_total: string;
  amount_paid: string | null;
  outstanding: string | null;
  overdue: boolean;
  payment_status: "unpaid" | "partial" | "paid" | null;
  /** Set for a credit note (sales) or debit note (purchase); null for an ordinary invoice / bill. */
  note_kind: "credit_note" | "debit_note" | null;
  note_reason: "sales_return" | "post_sale_discount" | "pricing_correction" | "other" | null;
  original_invoice_id: string | null;
}

export interface DocumentLine {
  line_no: number;
  item_id: string | null;
  description: string;
  hsn_sac: string | null;
  quantity: string;
  unit: string;
  rate: string;
  price_includes_tax: boolean;
  discount_percent: string;
  discount_amount: string;
  gst_rate: string;
  taxable_value: string;
  cgst_amount: string;
  sgst_amount: string;
  utgst_amount: string;
  igst_amount: string;
  line_total: string;
}

export interface PartySnapshot {
  name: string; gstin: string | null; gst_treatment?: GstTreatment; state_code: string | null; state_name: string | null;
  address_line1: string | null; address_line2: string | null; city: string | null; pin_code: string | null; phone: string | null; email: string | null;
}

export interface SellerSnapshot extends PartySnapshot { legal_name: string | null; trade_name: string | null; pan: string | null }

export interface PaymentDetails {
  bank: { account_name: string; bank_name: string | null; account_number: string; ifsc: string | null; branch: string | null } | null;
  upi_id: string | null;
  payee_name: string;
}
export interface InvoicePaymentSettings { bank_ledger_id: string | null; upi_id: string | null; show_on_invoice: boolean }

export interface NoteIssued { id: string; number: string; note_kind: "credit_note" | "debit_note"; grand_total: string; status: DocStatus; invoice_date: string }

export interface DocumentDetail extends DocumentSummary {
  /** Notes only: the number of the document being corrected. */
  original_number: string | null;
  /** Posted invoices / bills: the credit / debit notes issued against them. */
  notes_issued: NoteIssued[];
  /** Purchase drafts: the total typed from the supplier's bill, when it differs from the auto-rounded total. */
  bill_total: string | null;
  place_of_supply: string | null;
  place_of_supply_name: string | null;
  tax_regime: "intra" | "inter" | "none";
  seller_gstin: string | null;
  seller_state_code: string | null;
  gst_registration_id: string | null;
  party: PartySnapshot;
  seller: SellerSnapshot;
  /** Sales invoices: the bank account / UPI ID printed under "How to pay" (null when none is set up). */
  payment_details?: PaymentDetails | null;
  notes: string | null;
  terms: string | null;
  voucher_id: string | null;
  discount_total: string;
  cgst_total: string;
  sgst_total: string;
  utgst_total: string;
  igst_total: string;
  round_off: string;
  posted_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  lines: DocumentLine[];
  /** Sales invoices made with "Convert to invoice": the quotation they came from. */
  quotation_id?: string | null;
  quotation_number?: string | null;
}

/** Stored status of a quotation; `stage` adds converted (a live invoice was made from it) and expired (open, past valid-until). */
export type QuotationStage = "open" | "accepted" | "declined" | "converted" | "expired";

export interface QuotationSummary {
  id: string;
  number: string;
  status: "open" | "accepted" | "declined";
  stage: QuotationStage;
  /** The quotation date (same key as invoices so the shared form and paper can use it). */
  invoice_date: string;
  /** Valid until. */
  due_date: string | null;
  reference_no: string | null;
  party_id: string;
  party_name: string | null;
  document_type: "tax_invoice" | "bill_of_supply";
  taxable_total: string;
  tax_total: string;
  grand_total: string;
  /** The live sales invoice made from it, if any. */
  invoice: { id: string; number: string | null; status: DocStatus } | null;
}

export interface QuotationDetail extends QuotationSummary {
  direction: "sale";
  place_of_supply: string | null;
  place_of_supply_name: string | null;
  tax_regime: "intra" | "inter" | "none";
  seller_gstin: string | null;
  seller_state_code: string | null;
  gst_registration_id: string | null;
  party: PartySnapshot;
  seller: SellerSnapshot;
  notes: string | null;
  terms: string | null;
  discount_total: string;
  cgst_total: string;
  sgst_total: string;
  utgst_total: string;
  igst_total: string;
  round_off: string;
  created_at: string | null;
  status_changed_at: string | null;
  lines: DocumentLine[];
}

/** What you POST/PUT. The server computes every tax figure; never send one. */
export interface DocumentLineInput {
  item_id?: string | null;
  description?: string | null;
  hsn_sac?: string | null;
  quantity: string;
  unit?: string | null;
  rate?: string | null;
  discount_percent?: string;
  discount_amount?: string;
  gst_rate?: string | null;
  price_includes_tax?: boolean | null;
}

export interface DocumentInput {
  party_id: string;
  invoice_date: string;
  due_date?: string | null;
  reference_no?: string | null;
  place_of_supply?: string | null;
  gst_registration_id?: string | null;
  notes?: string | null;
  terms?: string | null;
  /** Purchase bills only: the total printed on the supplier's bill (accepted within one rupee of the computed total). */
  bill_total?: string | null;
  /** Credit / debit notes only. */
  original_invoice_id?: string | null;
  note_reason?: "sales_return" | "post_sale_discount" | "pricing_correction" | "other" | null;
  lines: DocumentLineInput[];
  post?: boolean;
}

/** GET /app/sales/credit-notes/creditable/{id} (and the purchases/debit-notes twin). */
export interface Creditable { original: DocumentDetail; already_noted: string; remaining: string }

export const NOTE_REASONS: { value: NonNullable<DocumentInput["note_reason"]>; label: string }[] = [
  { value: "sales_return", label: "Goods returned" }, { value: "post_sale_discount", label: "Discount / rebate after sale" },
  { value: "pricing_correction", label: "Price or quantity correction" }, { value: "other", label: "Other" },
];

export interface DocumentPreview {
  document_type: "tax_invoice" | "bill_of_supply";
  tax_regime: "intra" | "inter" | "none";
  charge_gst: boolean;
  itc_eligible: boolean;
  place_of_supply: string | null;
  place_of_supply_name: string | null;
  seller_gstin: string | null;
  taxable_total: string; discount_total: string; cgst_total: string; sgst_total: string; utgst_total: string; igst_total: string;
  tax_total: string; round_off: string; grand_total: string;
  lines: { description: string; hsn_sac: string | null; unit: string; quantity: string; rate: string; gst_rate: string; discount: string;
    taxable_value: string; cgst_amount: string; sgst_amount: string; utgst_amount: string; igst_amount: string; line_total: string }[];
}

// ------------------------------------------------------------------------------------------------ vouchers
export interface VoucherSummary {
  id: string; number: string; type: string; date: string; status: "posted" | "cancelled";
  party_id: string | null; party_name: string | null; amount: string; narration: string | null; reference: string | null; source: string;
}

export interface VoucherDetail extends VoucherSummary {
  lines: { line_no: number; ledger_id: string; ledger_name: string; debit: string; credit: string; narration: string | null; is_reversal: boolean }[];
  /** `released` is true on a cancelled receipt / payment: the amount was applied once but is no longer. */
  allocations: { invoice_id: string; number: string; invoice_date: string; amount: string; released: boolean }[];
  unallocated: string | null;
  posted_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
}

export interface SettlementInput {
  party_id: string;
  voucher_date: string;
  amount: string;
  account_ledger_id: string;
  mode: "cash" | "bank_transfer" | "upi" | "cheque" | "card" | "other";
  reference?: string | null;
  narration?: string | null;
  allocations?: { invoice_id: string; amount: string }[];
  auto_allocate?: boolean;
}

// ------------------------------------------------------------------------------------------------ reports
export interface TrialBalance {
  from: string; to: string;
  rows: { ledger_id: string | null; name: string; group: string; nature: string; opening: DrCr; debit: string; credit: string; closing: DrCr; derived?: boolean }[];
  totals: { closing_debit: string; closing_credit: string; period_debit: string; period_credit: string };
  difference: string | null; difference_side: "Dr" | "Cr" | null; balanced: boolean; notes: string[];
}

export interface LedgerStatement {
  ledger: { id: string; name: string; group: string; nature: string; is_system?: boolean };
  from: string; to: string; opening: DrCr; closing: DrCr; total_debit: string; total_credit: string; truncated: boolean;
  rows: { date: string; voucher_id: string; number: string; type: string; narration: string | null; reference: string | null; debit: string; credit: string; balance: DrCr; is_reversal: boolean; voucher_status: string }[];
  notes: string[];
}

export interface ProfitLoss {
  from: string; to: string; gross_profit: string; net_profit: string; stock_valuation_included: boolean; notes: string[];
  opening_stock?: string; closing_stock?: string;
  sections: { name: string; kind: "income" | "expense"; total: string; rows: { ledger_id: string; name: string; group: string; amount: string }[] }[];
}

export interface BalanceSheet {
  as_of: string; profit_and_loss: string; balanced: boolean; difference: string | null; difference_side: string | null; notes: string[];
  assets: { ledger_id: string | null; name: string; group: string; top_group: string; amount: string }[];
  liabilities: { ledger_id: string | null; name: string; group: string; top_group: string; amount: string }[];
  equity: { ledger_id: string | null; name: string; group: string; top_group: string; amount: string }[];
  totals: { assets: string; liabilities: string; equity: string; liabilities_and_equity: string };
}

export interface GstSummary {
  from: string; to: string; notes: string[]; missing_hsn_lines: number;
  heads: { head: string; output_tax: string; input_tax: string; net: string }[];
  totals: { output_tax: string; input_tax: string; net_payable: string };
  sales: Record<"b2b_tax_invoices" | "b2c_tax_invoices" | "bills_of_supply", { count: number; taxable: string; tax: string; total: string }>;
  purchases: { count: number; taxable: string; tax: string; total: string };
  credit_notes: { count: number; taxable: string; tax: string; total: string };
  debit_notes: { count: number; taxable: string; tax: string; total: string };
  hsn_summary: { hsn_sac: string; unit: string; gst_rate: string; quantity: string; taxable_value: string; central_tax: string; state_ut_tax: string; integrated_tax: string }[];
}

export interface Ageing {
  as_of: string; direction: DocDirection; notes: string[];
  totals: { not_due: string; d1_30: string; d31_60: string; d61_90: string; d90_plus: string; total: string };
  rows: { party_id: string; party_name: string | null; total: string; ledger_balance: string; other_balance: string;
    buckets: { not_due: string; d1_30: string; d31_60: string; d61_90: string; d90_plus: string };
    documents: { id: string; number: string | null; reference_no: string | null; invoice_date: string; due_date: string | null; total: string; outstanding: string; days_overdue: number; bucket: string }[] }[];
}

export interface Register {
  from: string; to: string; direction: DocDirection; notes: string[];
  totals: { taxable: string; cgst: string; sgst: string; utgst: string; igst: string; round_off: string; total: string };
  rows: { id: string; number: string | null; reference_no: string | null; date: string; status: DocStatus; party_name: string | null; gstin: string | null;
    document_type: string; note_kind: "credit_note" | "debit_note" | null; taxable: string; cgst: string; sgst: string; utgst: string; igst: string; round_off: string; total: string }[];
}

export const GST_TREATMENT_LABEL: Record<GstTreatment, string> = {
  registered: "Registered (has GSTIN)", unregistered: "Unregistered", composition: "Composition scheme", consumer: "Consumer (B2C)",
};

export const PAYMENT_MODES: { value: SettlementInput["mode"]; label: string }[] = [
  { value: "cash", label: "Cash" }, { value: "bank_transfer", label: "Bank transfer (NEFT / RTGS / IMPS)" }, { value: "upi", label: "UPI" },
  { value: "cheque", label: "Cheque" }, { value: "card", label: "Card" }, { value: "other", label: "Other" },
];

/** Common GST rate suggestions. These are SUGGESTIONS only: the user is responsible for the correct rate and HSN. */
export const COMMON_GST_RATES = ["0", "0.25", "3", "5", "12", "18", "28", "40"];

// ------------------------------------------------------------------------------------------------ stock
export interface StockRow {
  item_id: string; name: string; sku: string | null; unit: string; quantity: string; average_cost: string; value: string;
  reorder_level: string | null; low: boolean; negative: boolean; is_active: boolean; group_id: string | null; group: string | null;
}
export interface StockSummary {
  as_of: string; rows: StockRow[]; total_value: string; low_count: number; negative_count: number; notes: string[];
  group: { id: string; name: string } | null;
}
export interface StockLedgerRow {
  date: string;
  document: { type: "invoice" | "adjustment"; id: string; number: string | null; party: string | null; label: string; direction?: "sale" | "purchase"; note_kind?: "credit_note" | "debit_note" | null };
  qty_in: string; qty_out: string; unit_cost: string; balance_qty: string; balance_value: string;
}
export interface StockLedger {
  item: { id: string; name: string; sku: string | null; unit: string };
  from: string; to: string; opening: { quantity: string; value: string }; rows: StockLedgerRow[];
  totals: { qty_in: string; qty_out: string }; closing: { quantity: string; value: string; average_cost: string };
}
export interface StockAdjustment {
  id: string; number: string; date: string; kind: "opening" | "adjustment"; reason: string; status: "posted" | "cancelled";
  created_at: string | null; cancelled_at: string | null; cancel_reason: string | null; line_count?: number;
  lines?: { item_id: string; item_name: string; unit: string; direction: "in" | "out"; quantity: string; unit_cost: string | null; value: string | null }[];
}
