/**
 * Types for the bookkeeping set-up screens: bank reconciliation, chart of accounts, numbering series and financial years.
 * They mirror the dicts returned by backend/app/services/{banking,masters,settings_books}.py key for key.
 *
 * RULES (same as lib/books/types.ts): every amount is a STRING in JSON. Format with `money()`; add up with `lib/books/decimal.ts`.
 */
import type { AccountGroup, DrCr } from "@/lib/books/types";

// ------------------------------------------------------------------------------------------------ banking
export interface BankDetails { bank_name?: string; account_number?: string; ifsc?: string; branch?: string }

/** One row of `GET /app/banking/accounts` (banking.accounts). */
export interface BankAccountRow {
  id: string;
  name: string;
  is_active: boolean;
  bank_details: BankDetails;
  book_balance: DrCr;
  /** Journal lines of this ledger that are not yet ticked as cleared. */
  uncleared_entries: number;
  last_cleared_on: string | null;
}

export type ReconcileShow = "uncleared" | "cleared" | "all";

/** One journal line of the bank ledger (banking.reconcile_view -> rows). `line_id` is the integer id of the journal line. */
export interface ReconcileRow {
  line_id: number;
  date: string;
  voucher_id: string;
  number: string;
  /** Voucher code, e.g. "receipt", "payment", "journal". */
  type: string;
  narration: string | null;
  reference: string | null;
  /** Deposit (money in). */
  debit: string;
  /** Payment (money out). */
  credit: string;
  cleared_on: string | null;
  is_reversal: boolean;
  voucher_status: string;
}

/** `GET /app/banking/reconcile`. The last three keys exist only when a `statement_balance` was sent. */
export interface Reconciliation {
  ledger: { id: string; name: string; bank_details: BankDetails };
  as_of: string;
  show: ReconcileShow;
  rows: ReconcileRow[];
  /** More than 1000 rows matched: only the first 1000 (oldest first) are returned. The totals still cover everything. */
  truncated: boolean;
  opening_balance: DrCr;
  cleared_balance: DrCr;
  uncleared_deposits: string;
  uncleared_payments: string;
  book_balance: DrCr;
  notes: string[];
  statement_balance?: string;
  /** statement balance minus cleared balance (signed: money in the bank counts as positive). */
  difference?: string;
  reconciled?: boolean;
}

export interface ClearItem { line_id: number; cleared_on: string }
export interface ClearResult { cleared: number }
export interface UnclearResult { uncleared: number }

/** Most entries the server accepts in one "clear" request. */
export const MAX_CLEAR_AT_ONCE = 500;

// ------------------------------------------------------------------------------------------------ chart of accounts
/** `GET /app/account-groups` (masters.list_groups): the shared AccountGroup plus counts. */
export interface AccountGroupRow extends AccountGroup {
  ledger_count: number;
  child_count: number;
}

export type Nature = AccountGroup["nature"];

// ------------------------------------------------------------------------------------------------ numbering series
/** `GET /app/voucher-types` (settings_books.voucher_type_dict). */
export interface VoucherSeries {
  id: string;
  code: string;
  name: string;
  prefix: string;
  suffix: string;
  /** Number of digits, 1-8 (the form calls it "digits"). */
  padding: number;
  start_number: number;
  reset_period: "never" | "yearly";
  affects_accounts: boolean;
  /** Documents numbered with this series so far. */
  used_count: number;
  /** The number the next document would get (server-computed preview), or null. */
  next_number: string | null;
  /** GST documents (invoices, credit/debit notes...) have a legal maximum length. */
  gst_document: boolean;
  max_length: number | null;
}

/** Body of `PUT /app/voucher-types/{id}` (VoucherTypeIn; the server refuses unknown keys). */
export interface VoucherSeriesInput {
  prefix: string;
  suffix: string;
  padding: number;
  start_number: number;
  reset_period: "never" | "yearly";
}

// ------------------------------------------------------------------------------------------------ financial years
/** `GET /app/financial-years` (settings_books.list_years). */
export interface FinancialYearRow {
  id: string;
  label: string;
  starts_on: string;
  ends_on: string;
  status: "open" | "closed";
  /** Entries (vouchers) posted in this year. */
  voucher_count: number;
  /** Draft invoices/bills dated within this year. */
  draft_documents: number;
  can_close: boolean;
  is_current: boolean;
}

export interface FinancialYearList { items: FinancialYearRow[]; current: string | null }
