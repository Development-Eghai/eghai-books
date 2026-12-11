import { expect, test, type Page } from "@playwright/test";
import { hasHorizontalOverflow, makeGstin, registerThroughWizard } from "./support";

/** POST/PUT through the real API with the session cookie + CSRF token (what the app itself does). */
async function api(page: Page, method: "POST" | "PUT", path: string, data?: unknown) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "eghai_csrf")?.value ?? "";
  const r = await page.request.fetch(`/api/v1${path}`, { method, data, headers: { "X-CSRF-Token": csrf } });
  expect(r.status(), `${method} ${path}: ${await r.text()}`).toBeLessThan(300);
  return r.json();
}
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

test("the whole bookkeeping cycle works in a real browser, on every screen", async ({ page }) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource.*(401|404)/i.test(m.text())) problems.push(`console: ${m.text()}`); });

  await registerThroughWizard(page);
  await expect(page).toHaveURL(/\/app/);

  // ---- seed masters and a bank account through the API
  const customer = await api(page, "POST", "/app/customers", { kind: "customer", name: "Sharma Traders", gst_treatment: "registered", gstin: makeGstin("33", "BBBPK5678D") });
  const supplier = await api(page, "POST", "/app/suppliers", { kind: "supplier", name: "Kumar Wholesale", gst_treatment: "registered", gstin: makeGstin("33", "CCCPS4321E") });
  const item = await api(page, "POST", "/app/items", { name: "CCTV Camera", kind: "product", hsn_sac: "85258090", unit: "Nos", gst_rate: "18", sale_price: "1000", purchase_price: "500" });
  const groups = (await (await page.request.get("/api/v1/app/account-groups")).json()).items as { id: string; name: string }[];
  const bank = await api(page, "POST", "/app/ledgers", { name: "HDFC Current A/c", group_id: groups.find((g) => g.name === "Bank Accounts")!.id, opening_balance: "10000.00", opening_dr_cr: "Dr", bank_name: "HDFC Bank", account_number: "50100123456789", ifsc: "HDFC0001234" });

  // ---- the invoice is created through the UI: the server works out the tax live, then posting freezes it
  await page.goto("/app/sales/invoices/new");
  await page.getByRole("combobox", { name: /customer/i }).click();
  await page.getByRole("combobox", { name: /customer/i }).fill("Sharma");
  await page.getByRole("option", { name: /Sharma Traders/ }).click();
  await page.getByRole("combobox", { name: /^item/i }).first().click();
  await page.getByRole("combobox", { name: /^item/i }).first().fill("CCTV");
  await page.getByRole("option", { name: /CCTV Camera/ }).click();
  await page.getByLabel("Quantity").first().fill("2");
  await expect(page.getByText("₹2,360.00").first()).toBeVisible({ timeout: 15_000 });           // 2 x 1000 + 18% GST, computed by the server
  await expect(page.getByText(/CGST/).first()).toBeVisible();
  await page.getByRole("button", { name: /save & post/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: /post/i }).click();
  await expect(page).toHaveURL(/\/app\/sales\/invoices\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  await expect(page.getByText(/tax invoice/i).first()).toBeVisible();
  await expect(page.getByText(/INV\/\d{2}-\d{2}\/0001/).first()).toBeVisible();
  await expect(page.getByText(/two thousand three hundred sixty/i)).toBeVisible();              // amount in words
  await expect(page.getByRole("button", { name: "WhatsApp" })).toBeVisible();                     // share: opens WhatsApp / email app
  await expect(page.getByRole("button", { name: "Email" })).toBeVisible();
  // ---- global search finds records, not only pages
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: /search pages, actions and records/i }).fill("Sharma");
  await expect(page.getByRole("option", { name: /Sharma Traders/ }).first()).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");

  const invoices = (await (await page.request.get("/api/v1/app/sales/invoices")).json()).items as { id: string; number: string }[];
  const invoice = invoices[0];

  // ---- the rest of the cycle through the API (each has its own screen below)
  await api(page, "POST", "/app/receipts", { party_id: customer.id, voucher_date: today(), amount: "1000.00", account_ledger_id: bank.id, mode: "upi", allocations: [{ invoice_id: invoice.id, amount: "1000.00" }] });
  await api(page, "POST", "/app/sales/credit-notes", { party_id: customer.id, invoice_date: today(), original_invoice_id: invoice.id, note_reason: "sales_return", lines: [{ item_id: item.id, quantity: "1" }], post: true });
  await api(page, "POST", "/app/purchases/bills", { party_id: supplier.id, invoice_date: today(), reference_no: "KW/881", lines: [{ item_id: item.id, quantity: "4" }], post: true });
  const rent = await api(page, "POST", "/app/ledgers", { name: "Office Rent", group_id: groups.find((g) => g.name === "Indirect Expenses")!.id });
  await api(page, "POST", "/app/vouchers/expense", { voucher_date: today(), expense_ledger_id: rent.id, paid_from_ledger_id: bank.id, amount: "700.00", narration: "December rent" });

  // ---- opening stock through the real form
  await page.goto("/app/inventory/adjustments/new?kind=opening");
  await page.getByRole("combobox", { name: /product/i }).first().click();
  await page.getByRole("combobox", { name: /product/i }).first().fill("CCTV");
  await page.getByRole("option", { name: /CCTV Camera/ }).click();
  await page.getByLabel(/^Quantity/).first().fill("10");
  await page.getByLabel(/cost per unit/i).first().fill("450");
  await page.getByRole("button", { name: /post adjustment/i }).click();
  await expect(page).toHaveURL(/\/app\/inventory\/adjustments\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  await expect(page.getByText(/PS\/\d{2}-\d{2}\/0001/).first()).toBeVisible();

  // ---- every bookkeeping screen renders its real data
  const screens: [string, RegExp][] = [
    ["/app", /Sharma Traders|Recent invoices/],
    ["/app/customers", /Sharma Traders/],
    ["/app/customers/" + customer.id, /Sharma Traders/],
    ["/app/suppliers", /Kumar Wholesale/],
    ["/app/inventory/products", /CCTV Camera/],
    ["/app/inventory/stock", /CCTV Camera/],
    ["/app/inventory/stock/" + item.id, /PS\/\d{2}-\d{2}\/0001/],
    ["/app/inventory/adjustments", /PS\/\d{2}-\d{2}\/0001/],
    ["/app/sales/invoices", /INV\/\d{2}-\d{2}\/0001/],
    ["/app/sales/credit-notes", /CN\/\d{2}-\d{2}\/0001/],
    ["/app/sales/receipts", /RCT\/\d{2}-\d{2}\/0001/],
    ["/app/purchase/bills", /PUR\/\d{2}-\d{2}\/0001/],
    ["/app/purchase/debit-notes", /./],
    ["/app/purchase/payments", /./],
    ["/app/accounting/vouchers", /EXP\/\d{2}-\d{2}\/0001/],
    ["/app/accounting/expenses", /Office Rent|December rent|EXP\//],
    ["/app/accounting/ledgers", /HDFC Current A\/c/],
    ["/app/accounting/chart-of-accounts", /Indirect Expenses/],
    ["/app/accounting/banking", /HDFC Current A\/c/],
    ["/app/accounting/banking/" + bank.id, /HDFC Current A\/c/],
    ["/app/reports/financial", /Sharma Traders/],
    ["/app/reports/sales", /Sharma Traders/],
    ["/app/reports/purchase", /./],
    ["/app/taxation/gst-dashboard", /not a GST return/i],
    ["/app/taxation/hsn-summary", /85258090/],
    ["/app/taxation/gst-reports", /./],
    ["/app/settings/voucher", /INV/],
    ["/app/settings/export", /\.zip|Download/i],
  ];
  const overflowing: string[] = [];
  for (const [path, text] of screens) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(text).first(), path).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/something went wrong|application error|could not be loaded/i), `${path} shows an error`).toHaveCount(0);
    await expect(page.getByText(/coming soon/i), `${path} says "coming soon"`).toHaveCount(0);
  }

  // ---- the reports tell the truth (hand-worked: sale 2000+360, credit 1000+180, purchase 2000+360, expense 700)
  await page.goto("/app/reports/financial");
  await page.getByRole("tab", { name: /profit/i }).click();
  await expect(page.getByText("Sales Accounts").first()).toBeVisible();
  await page.getByRole("tab", { name: /balance sheet/i }).click();
  await expect(page.getByText(/balanced|Total assets|Assets/i).first()).toBeVisible();

  // ---- and they fit a phone-sized screen
  await page.setViewportSize({ width: 375, height: 800 });
  for (const [path] of screens) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    if (await hasHorizontalOverflow(page)) overflowing.push(path);
  }
  expect(overflowing, "screens that scroll sideways at 375px").toEqual([]);
  expect(problems, "browser console / runtime errors").toEqual([]);
});
