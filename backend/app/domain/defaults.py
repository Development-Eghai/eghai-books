"""Default master data created for every new company during workspace provisioning."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

# (name, parent name or None, nature, affects_gross_profit)
ACCOUNT_GROUPS: list[tuple[str, str | None, str, bool]] = [
    ("Capital Account", None, "equity", False),
    ("Reserves & Surplus", "Capital Account", "equity", False),
    ("Current Assets", None, "asset", False),
    ("Bank Accounts", "Current Assets", "asset", False),
    ("Cash-in-Hand", "Current Assets", "asset", False),
    ("Deposits (Asset)", "Current Assets", "asset", False),
    ("Loans & Advances (Asset)", "Current Assets", "asset", False),
    ("Stock-in-Hand", "Current Assets", "asset", False),
    ("Sundry Debtors", "Current Assets", "asset", False),
    ("Fixed Assets", None, "asset", False),
    ("Investments", None, "asset", False),
    ("Current Liabilities", None, "liability", False),
    ("Duties & Taxes", "Current Liabilities", "liability", False),
    ("Provisions", "Current Liabilities", "liability", False),
    ("Sundry Creditors", "Current Liabilities", "liability", False),
    ("Long-term Liabilities", None, "liability", False),
    ("Secured Loans", "Long-term Liabilities", "liability", False),
    ("Unsecured Loans", "Long-term Liabilities", "liability", False),
    ("Sales Accounts", None, "income", True),
    ("Purchase Accounts", None, "expense", True),
    ("Direct Expenses", None, "expense", True),
    ("Direct Incomes", None, "income", True),
    ("Indirect Expenses", None, "expense", False),
    ("Indirect Incomes", None, "income", False),
]


@dataclass(frozen=True)
class LedgerSeed:
    name: str
    group: str
    system_key: str


# System ledgers are referenced by the posting engine through `system_key`, never by name, so renaming is safe.
LEDGERS: list[LedgerSeed] = [
    LedgerSeed("Cash", "Cash-in-Hand", "cash"),
    LedgerSeed("Profit & Loss A/c", "Reserves & Surplus", "profit_loss"),
    LedgerSeed("Sales", "Sales Accounts", "sales"),
    LedgerSeed("Sales Returns", "Sales Accounts", "sales_return"),
    LedgerSeed("Purchases", "Purchase Accounts", "purchase"),
    LedgerSeed("Purchase Returns", "Purchase Accounts", "purchase_return"),
    LedgerSeed("Cost of Goods Sold", "Direct Expenses", "cogs"),
    LedgerSeed("Freight Inward", "Direct Expenses", "freight_inward"),
    LedgerSeed("Freight Outward", "Indirect Expenses", "freight_outward"),
    LedgerSeed("Discount Allowed", "Indirect Expenses", "discount_allowed"),
    LedgerSeed("Discount Received", "Indirect Incomes", "discount_received"),
    LedgerSeed("Round Off", "Indirect Expenses", "round_off"),
    LedgerSeed("Inventory", "Stock-in-Hand", "inventory"),
    LedgerSeed("Output CGST", "Duties & Taxes", "output_cgst"),
    LedgerSeed("Output SGST", "Duties & Taxes", "output_sgst"),
    LedgerSeed("Output IGST", "Duties & Taxes", "output_igst"),
    LedgerSeed("Output UTGST", "Duties & Taxes", "output_utgst"),
    LedgerSeed("Output Cess", "Duties & Taxes", "output_cess"),
    LedgerSeed("Input CGST", "Duties & Taxes", "input_cgst"),
    LedgerSeed("Input SGST", "Duties & Taxes", "input_sgst"),
    LedgerSeed("Input IGST", "Duties & Taxes", "input_igst"),
    LedgerSeed("Input UTGST", "Duties & Taxes", "input_utgst"),
    LedgerSeed("Input Cess", "Duties & Taxes", "input_cess"),
    LedgerSeed("Advances from Customers", "Current Liabilities", "customer_advances"),
    LedgerSeed("Advances to Suppliers", "Loans & Advances (Asset)", "supplier_advances"),
]


@dataclass(frozen=True)
class VoucherTypeSeed:
    code: str
    name: str
    prefix: str
    affects_inventory: bool
    affects_accounts: bool


VOUCHER_TYPES: list[VoucherTypeSeed] = [
    VoucherTypeSeed("sales", "Sales", "INV", True, True),
    VoucherTypeSeed("purchase", "Purchase", "PUR", True, True),
    VoucherTypeSeed("receipt", "Receipt", "RCT", False, True),
    VoucherTypeSeed("payment", "Payment", "PAY", False, True),
    VoucherTypeSeed("contra", "Contra", "CTR", False, True),
    VoucherTypeSeed("journal", "Journal", "JV", False, True),
    VoucherTypeSeed("debit_note", "Debit Note", "DN", True, True),
    VoucherTypeSeed("credit_note", "Credit Note", "CN", True, True),
    VoucherTypeSeed("sales_return", "Sales Return", "SR", True, True),
    VoucherTypeSeed("purchase_return", "Purchase Return", "PR", True, True),
    VoucherTypeSeed("expense", "Expense", "EXP", False, True),
    VoucherTypeSeed("quotation", "Quotation", "QTN", False, False),
    VoucherTypeSeed("delivery_note", "Delivery Note", "DLN", True, False),
    VoucherTypeSeed("receipt_note", "Receipt Note", "RCN", True, False),
    VoucherTypeSeed("stock_journal", "Stock Journal", "SJ", True, False),
    VoucherTypeSeed("physical_stock", "Physical Stock", "PS", True, False),
    VoucherTypeSeed("memorandum", "Memorandum", "MEMO", False, False),
    VoucherTypeSeed("optional", "Optional", "OPT", False, False),
    VoucherTypeSeed("reversing_journal", "Reversing Journal", "RJ", False, True),
]

# (symbol, name, GST UQC code, decimal places)
UNITS: list[tuple[str, str, str, int]] = [
    ("Nos", "Numbers", "NOS", 0), ("Pcs", "Pieces", "PCS", 0), ("Kg", "Kilograms", "KGS", 3),
    ("g", "Grams", "GMS", 3), ("Ltr", "Litres", "LTR", 3), ("ml", "Millilitres", "MLT", 3),
    ("Mtr", "Metres", "MTR", 2), ("Cm", "Centimetres", "CMS", 2), ("Box", "Box", "BOX", 0),
    ("Pack", "Packs", "PAC", 0), ("Set", "Sets", "SET", 0), ("Pair", "Pairs", "PRS", 0),
    ("Doz", "Dozens", "DOZ", 0), ("Bdl", "Bundles", "BDL", 0), ("Roll", "Rolls", "ROL", 0),
    ("Ctn", "Cartons", "CTN", 0), ("Bag", "Bags", "BAG", 0), ("Btl", "Bottles", "BTL", 0),
    ("Sq.m", "Square Metres", "SQM", 2), ("Sq.ft", "Square Feet", "SQF", 2), ("Ton", "Tonnes", "TON", 3),
    ("Qtl", "Quintals", "QTL", 3), ("Unit", "Units", "UNT", 0), ("Hrs", "Hours (services)", "OTH", 2),
    ("Day", "Days (services)", "OTH", 2),
]


def financial_year_for(today: date, fy_start_month: int) -> tuple[date, date, str]:
    """Return (start, end, label) of the financial year containing `today`."""
    start_year = today.year if today.month >= fy_start_month else today.year - 1
    start = date(start_year, fy_start_month, 1)
    end_year = start_year + (1 if fy_start_month > 1 else 0)
    end_month = fy_start_month - 1 or 12
    # last day of end_month
    nxt = date(end_year + (1 if end_month == 12 else 0), (end_month % 12) + 1, 1)
    end = date.fromordinal(nxt.toordinal() - 1)
    label = f"{start_year}-{str(start_year + 1)[-2:]}" if fy_start_month > 1 else str(start_year)
    return start, end, label
