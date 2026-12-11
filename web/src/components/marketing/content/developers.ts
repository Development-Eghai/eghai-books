import { SITE_URL } from "../seo";

/** Everything on /developers comes from here. Examples are real responses from the API (IDs shortened only where noted). */
export const API_BASE = `${SITE_URL}/api/public/v1`;
export const RATE_PER_MINUTE = 120;
export const API_VERSION = { version: "1.0", date: "10 December 2026", iso: "2026-12-10" };
/** Additions within version 1, newest first. */
export const API_CHANGES: { date: string; iso: string; text: string }[] = [
  { date: "11 December 2026", iso: "2026-12-11", text: "Added GET /gst/gstr-1 and GET /gst/gstr-3b: GST returns prepared from your books (never filed)." },
];

export interface Param { name: string; type: string; required?: boolean; text: string }
export interface Endpoint {
  id: string; method: "GET" | "POST" | "PUT"; path: string; title: string; text: string;
  access: "read" | "write"; idempotent?: boolean; query?: Param[]; body?: Param[]; example?: string; response?: string;
}
export interface EndpointGroup { id: string; title: string; text: string; endpoints: Endpoint[] }

const page: Param[] = [
  { name: "limit", type: "number", text: "How many records to return, 1 to 200 (default 50)." },
  { name: "offset", type: "number", text: "How many records to skip, for the next page (default 0)." },
];

const ITEM_BODY: Param[] = [
  { name: "name", type: "string", required: true, text: "2 to 200 characters, unique among your items." },
  { name: "kind", type: "string", text: "\"product\" (goods, default) or \"service\"." },
  { name: "unit", type: "string", text: "One of your units, such as \"Nos\", \"Kg\" or \"Box\" (default \"Nos\"). See GET /units." },
  { name: "hsn_sac", type: "string", text: "HSN code (goods) or SAC code starting with 99 (services): 4, 6 or 8 digits." },
  { name: "gst_rate", type: "string", text: "GST % such as \"18\" (default \"0\")." },
  { name: "sale_price", type: "string", text: "Selling price per unit, up to 4 decimals." },
  { name: "purchase_price", type: "string", text: "Buying price per unit, up to 4 decimals." },
  { name: "price_includes_tax", type: "boolean", text: "true if the prices already include GST (default false)." },
  { name: "sku", type: "string", text: "Your own code, up to 60 characters, unique if used." },
  { name: "barcode", type: "string", text: "EAN / UPC or your own label, up to 64 characters without spaces, unique." },
  { name: "reorder_level", type: "string", text: "Products only: warn when stock falls to this quantity." },
  { name: "description", type: "string", text: "Up to 2,000 characters." },
];

const PARTY_BODY = (kind: "customer" | "supplier"): Param[] => [
  { name: "kind", type: "string", required: true, text: `Always "${kind}".` },
  { name: "name", type: "string", required: true, text: "2 to 200 characters." },
  { name: "gst_treatment", type: "string", text: "\"registered\", \"unregistered\" (default), \"composition\" or \"consumer\"." },
  { name: "gstin", type: "string", text: "Needed when registered. Checked for format, state code and check digit only." },
  { name: "state_code", type: "string", text: "Two-digit GST state code, such as \"33\" for Tamil Nadu. Decides CGST + SGST or IGST." },
  { name: "phone, email, contact_person", type: "string", text: "Contact details." },
  { name: "address_line1, address_line2, city, pin_code", type: "string", text: "Address." },
  { name: "credit_period_days", type: "number", text: "Days until an invoice is due (0 to 3650)." },
  { name: "opening_balance, opening_type", type: "string", text: "Balance brought forward, with \"Dr\" or \"Cr\"." },
];

const DOC_BODY = (party: string, numberNote: string): Param[] => [
  { name: "party_id", type: "uuid", required: true, text: `The ${party}'s id.` },
  { name: "invoice_date", type: "date", required: true, text: "YYYY-MM-DD. Must fall in an open financial year." },
  { name: "lines", type: "array", required: true, text: "1 to 200 lines (see the line fields below)." },
  { name: "post", type: "boolean", text: `false (default) saves a draft; true posts it at once: ${numberNote}` },
  { name: "due_date", type: "date", text: "Defaults from the party's credit period." },
  { name: "reference_no", type: "string", text: "Your own reference, such as an order number (up to 60 characters)." },
  { name: "place_of_supply", type: "string", text: "Two-digit state code; defaults from the party's state." },
  { name: "notes, terms", type: "string", text: "Printed on the document (up to 2,000 characters each)." },
];

const GST_QUERY: Param[] = [
  { name: "period", type: "string", text: "YYYY-MM, such as \"2026-11\". For a quarterly return, the quarter's last month. Default: the last finished month (or quarter)." },
  { name: "frequency", type: "string", text: "\"monthly\" or \"quarterly\" (QRMP). Default: the filing frequency saved for the GSTIN." },
  { name: "registration_id", type: "uuid", text: "Which GSTIN, when the company has more than one. Default: the default registration." },
];

export const LINE_FIELDS: Param[] = [
  { name: "item_id", type: "uuid", text: "A product or service. Its description, HSN/SAC, unit, rate and GST % are filled in for you." },
  { name: "description", type: "string", text: "Needed when there is no item_id (a one-off line)." },
  { name: "quantity", type: "string", required: true, text: "More than 0, up to 4 decimals." },
  { name: "rate", type: "string", text: "Price per unit. Leave out to use the item's price." },
  { name: "discount_percent", type: "string", text: "Discount as a percentage of the line, or" },
  { name: "discount_amount", type: "string", text: "a fixed discount in rupees." },
  { name: "gst_rate", type: "string", text: "Leave out to use the item's GST %." },
  { name: "unit, hsn_sac, price_includes_tax", type: "", text: "Leave out to use the item's values." },
];

const SETTLE_BODY = (party: string): Param[] => [
  { name: "party_id", type: "uuid", required: true, text: `The ${party}'s id.` },
  { name: "voucher_date", type: "date", required: true, text: "YYYY-MM-DD." },
  { name: "amount", type: "string", required: true, text: "More than 0, 2 decimals, such as \"2000.00\"." },
  { name: "account_ledger_id", type: "uuid", required: true, text: "The cash or bank account. Get it from GET /ledgers?cash_bank_only=true." },
  { name: "mode", type: "string", text: "\"cash\" (default), \"bank_transfer\", \"upi\", \"cheque\", \"card\" or \"other\"." },
  { name: "reference", type: "string", text: "UTR, cheque number or similar (up to 60 characters)." },
  { name: "allocations", type: "array", text: "[{\"invoice_id\": \"…\", \"amount\": \"…\"}] to settle specific documents of this party." },
  { name: "auto_allocate", type: "boolean", text: "true to settle the oldest open documents first instead." },
  { name: "narration", type: "string", text: "A note (up to 500 characters)." },
];

const LIST_DOCS: Param[] = [
  { name: "status", type: "string", text: "\"draft\", \"posted\" or \"cancelled\"." },
  { name: "party_id", type: "uuid", text: "Only this customer or supplier." },
  { name: "from, to", type: "date", text: "Document date range, YYYY-MM-DD." },
  { name: "payment", type: "string", text: "\"unpaid\", \"partial\", \"paid\" or \"overdue\"." },
  { name: "q", type: "string", text: "Search by number, reference or party name." },
  ...page,
];

export const ENDPOINT_GROUPS: EndpointGroup[] = [
  {
    id: "basics", title: "Your key and lists you need", text: "Check the key, and look up the units and cash or bank accounts other requests refer to.",
    endpoints: [
      {
        id: "me", method: "GET", path: "/me", access: "read", title: "Check your key",
        text: "Which business and company the key works with, its access, and whose permissions it uses. A good first call.",
        response: `{
  "business": { "name": "Demo Traders", "client_code": "EGB-C-000041" },
  "company": { "id": "fd60b12e-…", "name": "Demo Traders", "state_code": "33", "gst_registered": true },
  "key": { "name": "Online shop sync", "prefix": "egb_9LLVUMTu", "scope": "read" },
  "acting_as": "owner@yourbusiness.in",
  "rate_limit_per_minute": 120
}`,
      },
      { id: "units", method: "GET", path: "/units", access: "read", title: "List units of measure", text: "Your units (symbol, name, GST UQC and decimals), used in the unit field of items and lines." },
      {
        id: "ledgers", method: "GET", path: "/ledgers", access: "read", title: "List accounts (ledgers)",
        text: "Use cash_bank_only=true to get the cash and bank accounts that receipts and payments go into.",
        query: [{ name: "cash_bank_only", type: "boolean", text: "Only cash and bank accounts." }, { name: "q", type: "string", text: "Search by name." }, ...page],
      },
    ],
  },
  {
    id: "items", title: "Products and services", text: "Your item master, with stock on hand for products.",
    endpoints: [
      {
        id: "items-list", method: "GET", path: "/items", access: "read", title: "List products and services",
        text: "Search by name, SKU, HSN or the exact barcode.",
        query: [{ name: "q", type: "string", text: "Search text." }, { name: "kind", type: "string", text: "\"product\" or \"service\"." },
          { name: "active", type: "boolean", text: "true for active items only." }, ...page],
        response: `{
  "items": [
    {
      "id": "75aa0ca3-…", "name": "CCTV Camera", "kind": "product", "sku": null, "barcode": "8901234567893",
      "hsn_sac": "85258090", "unit": "Nos", "gst_rate": "18",
      "sale_price": "1000.0000", "purchase_price": "500.0000", "price_includes_tax": false,
      "stock_qty": "25", "stock_group": "Electronics › Mobiles", "reorder_level": null,
      "description": null, "is_active": true
    }
  ],
  "total": 2
}`,
      },
      { id: "items-barcode", method: "GET", path: "/items/by-barcode", access: "read", title: "Find a product by barcode",
        text: "The active item whose barcode is exactly this code, with stock on hand. 404 if none.",
        query: [{ name: "code", type: "string", required: true, text: "The barcode, as a scanner reads it." }] },
      { id: "items-get", method: "GET", path: "/items/{id}", access: "read", title: "Get one product or service", text: "One item by its id." },
      {
        id: "items-create", method: "POST", path: "/items", access: "write", idempotent: true, title: "Create a product or service",
        text: "Returns the new item with its id (201).", body: ITEM_BODY,
        example: `{ "name": "Tea 250g", "unit": "Nos", "hsn_sac": "09024020", "gst_rate": "5",
  "sale_price": "140", "purchase_price": "112", "barcode": "8901063010236" }`,
      },
      { id: "items-update", method: "PUT", path: "/items/{id}", access: "write", title: "Update a product or service",
        text: "Send the whole item (the same fields as create). Fields you leave out go back to their defaults, so read it first and change what you need.", body: ITEM_BODY },
      {
        id: "stock", method: "GET", path: "/stock", access: "read", title: "Stock on hand",
        text: "Quantity, weighted average cost and value of every product on a date. Needs the inventory feature.",
        query: [{ name: "as_of", type: "date", text: "YYYY-MM-DD (default today)." }, { name: "q", type: "string", text: "Search by name or SKU." }],
        response: `{
  "as_of": "2026-12-10",
  "rows": [
    { "item_id": "75aa0ca3-…", "name": "CCTV Camera", "unit": "Nos", "quantity": "25",
      "average_cost": "460.00", "value": "11500.00", "reorder_level": null, "low": false, "negative": false }
  ],
  "total_value": "11500.00", "low_count": 0, "negative_count": 0
}`,
      },
    ],
  },
  {
    id: "parties", title: "Customers and suppliers", text: "Both work the same way; use /customers or /suppliers.",
    endpoints: [
      {
        id: "customers-list", method: "GET", path: "/customers", access: "read", title: "List customers (or GET /suppliers)",
        text: "Each comes with its current balance: Dr means they owe you, Cr means you owe them.",
        query: [{ name: "q", type: "string", text: "Name, GSTIN, phone or email." }, { name: "active", type: "boolean", text: "true for active only." }, ...page],
        response: `{
  "items": [
    { "id": "981c9a79-…", "kind": "customer", "name": "Sharma Traders", "gst_treatment": "registered",
      "gstin": "33BBBPK5678D1ZS", "state_code": "33", "state_name": "Tamil Nadu", "phone": null, "email": null,
      "credit_period_days": null, "is_active": true, "balance": { "amount": "11818.00", "side": "Dr" } }
  ],
  "total": 1
}`,
      },
      { id: "customers-get", method: "GET", path: "/customers/{id}", access: "read", title: "Get one customer (or supplier)", text: "Full details of one party." },
      { id: "customers-create", method: "POST", path: "/customers", access: "write", idempotent: true, title: "Create a customer (or POST /suppliers)",
        text: "Returns the new party with its id (201).", body: PARTY_BODY("customer"),
        example: `{ "kind": "customer", "name": "Anand Stores", "gst_treatment": "unregistered",
  "state_code": "33", "phone": "9840012345" }` },
      { id: "customers-update", method: "PUT", path: "/customers/{id}", access: "write", title: "Update a customer (or supplier)",
        text: "Send the whole record, as for create.", body: PARTY_BODY("customer") },
    ],
  },
  {
    id: "invoices", title: "Sales invoices and purchase bills",
    text: "Both work the same way; use /sales-invoices or /purchase-bills. GST (CGST + SGST or IGST), totals and round-off are worked out by eGhai Books exactly as in the app.",
    endpoints: [
      { id: "inv-list", method: "GET", path: "/sales-invoices", access: "read", title: "List sales invoices (or GET /purchase-bills)", text: "Newest first, with totals and payment status.", query: LIST_DOCS },
      {
        id: "inv-get", method: "GET", path: "/sales-invoices/{id}", access: "read", title: "Get one invoice with its lines, GST and payments",
        text: "Everything on the invoice: party and seller details, every line with its GST, the totals, what has been paid and what is outstanding.",
        response: `{
  "id": "a6278501-…", "status": "posted", "number": "INV/26-27/0002",
  "invoice_date": "2026-12-10", "due_date": "2026-12-11", "party_name": "Sharma Traders",
  "taxable_total": "4210.00", "cgst_total": "378.90", "sgst_total": "378.90", "igst_total": "0.00",
  "tax_total": "757.80", "round_off": "0.20", "grand_total": "4968.00",
  "amount_paid": "0.00", "outstanding": "4968.00", "payment_status": "unpaid",
  "lines": [
    { "line_no": 1, "item_id": "75aa0ca3-…", "description": "CCTV Camera", "hsn_sac": "85258090",
      "quantity": "2", "unit": "Nos", "rate": "1000", "discount_percent": "2", "discount_amount": "40.00",
      "gst_rate": "18", "taxable_value": "1960.00", "cgst_amount": "176.40", "sgst_amount": "176.40",
      "igst_amount": "0.00", "line_total": "2312.80" }
  ],
  "…": "plus party, seller, place_of_supply, notes, terms and more"
}`,
      },
      {
        id: "inv-create", method: "POST", path: "/sales-invoices", access: "write", idempotent: true, title: "Create an invoice (or POST /purchase-bills)",
        text: "Creates a draft, or posts it at once with \"post\": true. Returns the whole invoice (201). Posting records the sale in the books and reduces stock.",
        body: DOC_BODY("customer", "it gets its number, is recorded in the books, and stock moves."),
        example: `{
  "party_id": "981c9a79-…",
  "invoice_date": "2026-12-10",
  "reference_no": "SHOP-1001",
  "post": true,
  "lines": [
    { "item_id": "75aa0ca3-…", "quantity": "2", "discount_percent": "2" },
    { "description": "Installation", "hsn_sac": "998734", "quantity": "1", "rate": "500", "gst_rate": "18" }
  ]
}`,
      },
      { id: "inv-post", method: "POST", path: "/sales-invoices/{id}/post", access: "write", idempotent: true, title: "Post a draft",
        text: "Gives the draft its number and records it. Returns the posted invoice." },
      { id: "inv-cancel", method: "POST", path: "/sales-invoices/{id}/cancel", access: "write", title: "Cancel a posted invoice",
        text: "Posted documents are never edited or deleted: cancelling reverses them in the books with a reason.",
        body: [{ name: "reason", type: "string", required: true, text: "5 to 300 characters." }], example: `{ "reason": "Order cancelled by the customer" }` },
    ],
  },
  {
    id: "money", title: "Receipts and payments", text: "Money received from customers (/receipts) and paid to suppliers (/payments).",
    endpoints: [
      {
        id: "rct-list", method: "GET", path: "/receipts", access: "read", title: "List receipts (or GET /payments)", text: "Newest first.",
        query: [{ name: "party_id", type: "uuid", text: "Only this party." }, { name: "status", type: "string", text: "\"posted\" or \"cancelled\"." },
          { name: "from, to", type: "date", text: "Date range." }, ...page],
        response: `{
  "items": [
    { "id": "9a44ce53-…", "number": "RCT/26-27/0001", "type": "receipt", "date": "2026-12-10", "status": "posted",
      "party_id": "981c9a79-…", "party_name": "Sharma Traders", "amount": "2000.00", "reference": null }
  ],
  "total": 1
}`,
      },
      { id: "rct-get", method: "GET", path: "/receipts/{id}", access: "read", title: "Get one receipt (or payment)", text: "With the documents it settled." },
      {
        id: "rct-create", method: "POST", path: "/receipts", access: "write", idempotent: true, title: "Record a receipt (or POST /payments)",
        text: "Records the money and settles the invoices you list. Returns the receipt (201).", body: SETTLE_BODY("customer"),
        example: `{
  "party_id": "981c9a79-…",
  "voucher_date": "2026-12-10",
  "amount": "4968.00",
  "account_ledger_id": "15f265de-…",
  "mode": "upi",
  "reference": "UTR 412345678901",
  "allocations": [ { "invoice_id": "a6278501-…", "amount": "4968.00" } ]
}`,
      },
    ],
  },
  {
    id: "gst", title: "GST returns", text: "GSTR-1 and GSTR-3B prepared from your posted documents, the same as the GST Returns screen. eGhai Books does not file returns: you check the figures and file on the GST portal yourself. Needs the GST feature and permission to view GST reports.",
    endpoints: [
      {
        id: "gstr1", method: "GET", path: "/gst/gstr-1", access: "read", title: "GSTR-1 prepared from your books",
        text: "Every GSTR-1 table for the period (B2B, B2C large, B2C others, credit notes, HSN summary, documents issued), the issues to fix before filing, and \"file\": the JSON to upload on the GST portal (Prepare offline › Upload) or open in the GST Returns Offline Tool. Nil-rated, exempt and non-GST totals (Table 8) are given in \"nil\" for you to enter on the portal. Answers 422 if the company has no GSTIN yet.",
        query: GST_QUERY,
        response: `{
  "registration": { "id": "deea8450-…", "gstin": "33AAAPL1234C1ZL", "state_code": "33", "filing_frequency": "monthly" },
  "period": { "from": "2026-12-01", "to": "2026-12-31", "month": "2026-12", "fp": "122026", "label": "December 2026", "frequency": "monthly" },
  "applicable": true,
  "summary": [
    { "table": "4A", "key": "b2b", "label": "B2B invoices (to registered buyers)", "count": 2,
      "taxable": "11710.00", "igst": "0.00", "cgst": "1053.90", "sgst": "1053.90", "cess": "0.00" }
  ],
  "issues": [],
  "file_name": "GSTR1_33AAAPL1234C1ZL_122026.json",
  "file": {
    "gstin": "33AAAPL1234C1ZL", "fp": "122026", "version": "GST3.2.2", "hash": "hash",
    "b2b": [ { "ctin": "33BBBPK5678D1ZS", "inv": [ { "inum": "INV/26-27/0001", "idt": "10-12-2026", "val": 8850.0, "pos": "33",
      "rchrg": "N", "inv_typ": "R", "itms": [ { "num": 1, "itm_det": { "rt": 18, "txval": 7500.0, "camt": 675.0, "samt": 675.0, "csamt": 0 } } ] } ] } ],
    "hsn": { "hsn_b2b": [ { "num": 1, "hsn_sc": "85258090", "desc": "CCTV Camera", "uqc": "NOS", "qty": 7.0, "rt": 18,
      "txval": 11710.0, "iamt": 0.0, "camt": 1053.9, "samt": 1053.9, "csamt": 0 } ] },
    "doc_issue": { "doc_det": [ { "doc_num": 1, "doc_typ": "Invoices for outward supply", "docs": [ { "num": 1,
      "from": "INV/26-27/0001", "to": "INV/26-27/0002", "totnum": 2, "cancel": 0, "net_issue": 2 } ] } ] }
  },
  "…": "plus b2b, b2cl, b2cs, cdnr, cdnur, hsn_b2b, hsn_b2c, documents and nil as tables, and notes"
}`,
      },
      {
        id: "gstr3b", method: "GET", path: "/gst/gstr-3b", access: "read", title: "GSTR-3B figures from your books",
        text: "The figure for each GSTR-3B box (3.1, 3.2, 4 and 5), to compare with what the GST portal fills in. A box the books cannot work out (such as reverse charge) has \"tracked\": false and a note instead of a number. There is no upload file: GSTR-3B is filled in on the portal.",
        query: GST_QUERY,
        response: `{
  "period": { "from": "2026-12-01", "to": "2026-12-31", "month": "2026-12", "fp": "122026", "label": "December 2026", "frequency": "monthly" },
  "outward": [
    { "box": "3.1(a)", "label": "Outward taxable supplies (other than zero rated, nil rated and exempted)", "tracked": true,
      "taxable": "11710.00", "igst": "0.00", "cgst": "1053.90", "sgst": "1053.90", "cess": "0.00" },
    { "box": "3.1(d)", "label": "Inward supplies (liable to reverse charge)", "tracked": false,
      "note": "Reverse charge isn't recorded in eGhai Books." }
  ],
  "totals": {
    "tax": { "igst": "0.00", "cgst": "1053.90", "sgst": "1053.90", "cess": "0.00" },
    "itc": { "igst": "0.00", "cgst": "1872.00", "sgst": "1872.00", "cess": "0.00" }
  },
  "…": "plus registration, inter_state (3.2), itc (4), exempt_inward (5), issues and notes"
}`,
      },
    ],
  },
];

export const ERROR_CODES: { status: number; code: string; meaning: string }[] = [
  { status: 401, code: "api_key_missing", meaning: "No Authorization header, or it does not start with Bearer." },
  { status: 401, code: "api_key_invalid", meaning: "The key is mistyped, expired or revoked." },
  { status: 401, code: "api_key_owner_removed", meaning: "The person who created the key no longer has access. Create a new key." },
  { status: 403, code: "api_key_read_only", meaning: "A read-only key tried to change something." },
  { status: 403, code: "permission_denied", meaning: "The key's creator is not allowed to do this (their role decides)." },
  { status: 403, code: "feature_not_entitled", meaning: "The plan does not include API access, or the feature this endpoint needs." },
  { status: 403, code: "license_expired", meaning: "The subscription has expired: reading works, changes are refused until it is renewed." },
  { status: 404, code: "not_found", meaning: "No such record in this company (records of other businesses are never visible)." },
  { status: 409, code: "idempotency_key_reused", meaning: "The Idempotency-Key was already used for a different request." },
  { status: 409, code: "idempotency_in_progress", meaning: "The same Idempotency-Key is being processed right now. Retry shortly." },
  { status: 422, code: "validation_error", meaning: "Something in the request is wrong. \"fields\" says which field and why." },
  { status: 429, code: "rate_limited", meaning: `More than ${RATE_PER_MINUTE} requests in a minute. Wait for the Retry-After seconds.` },
  { status: 500, code: "server_error", meaning: "Our fault. Retry later; if it keeps happening, send us the request_id." },
];
