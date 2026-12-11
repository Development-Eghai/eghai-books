import { expect, test, type Page } from "@playwright/test";
import { makeGstin, registerThroughWizard } from "./support";

async function api(page: Page, path: string, data: unknown) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "eghai_csrf")?.value ?? "";
  const r = await page.request.fetch(`/api/v1${path}`, { method: "POST", data, headers: { "X-CSRF-Token": csrf } });
  expect(r.status(), `POST ${path}: ${await r.text()}`).toBeLessThan(300);
  return r.json();
}

test("a quotation is priced like an invoice, printed, and converted to a draft invoice", async ({ page }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource.*(401|404)/i.test(m.text())) problems.push(`console: ${m.text()}`); });

  await registerThroughWizard(page);
  await api(page, "/app/customers", { kind: "customer", name: "Sharma Traders", gst_treatment: "registered", gstin: makeGstin("33", "BBBPK5678D") });
  await api(page, "/app/items", { name: "CCTV Camera", kind: "product", hsn_sac: "85258090", unit: "Nos", gst_rate: "18", sale_price: "1000", purchase_price: "500" });

  // ---- create through the UI: same live GST figures as an invoice, one Save button, a number at once
  await page.goto("/app/sales/quotations/new");
  await page.getByRole("combobox", { name: /customer/i }).click();
  await page.getByRole("combobox", { name: /customer/i }).fill("Sharma");
  await page.getByRole("option", { name: /Sharma Traders/ }).click();
  await page.getByRole("combobox", { name: /^item/i }).first().click();
  await page.getByRole("combobox", { name: /^item/i }).first().fill("CCTV");
  await page.getByRole("option", { name: /CCTV Camera/ }).click();
  await page.getByLabel("Quantity").first().fill("2");
  await expect(page.getByText("₹2,360.00").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /save & post/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Save quotation" }).click();
  await expect(page).toHaveURL(/\/app\/sales\/quotations\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  await expect(page.getByText(/QTN\/\d{2}-\d{2}\/0001/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "QUOTATION" })).toBeVisible();
  await expect(page.getByText("A price offer, not a tax invoice.")).toBeVisible();
  await expect(page.getByRole("button", { name: "WhatsApp" })).toBeVisible();

  // ---- convert: a draft invoice with the same total, linked back to the quotation
  await page.getByRole("button", { name: "Convert to invoice" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Make draft invoice" }).click();
  await expect(page).toHaveURL(/\/app\/sales\/invoices\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  await expect(page.getByText(/This is a draft/)).toBeVisible();
  await expect(page.getByText(/two thousand three hundred sixty/i)).toBeVisible();                // same total as the quotation
  await page.getByRole("link", { name: /QTN\/\d{2}-\d{2}\/0001/ }).click();
  await expect(page.getByText(/Converted to invoice/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Convert to invoice" })).toHaveCount(0);

  // ---- the list shows it as converted
  await page.goto("/app/sales/quotations");
  await expect(page.getByRole("cell", { name: "Converted" })).toBeVisible({ timeout: 15_000 });
  expect(problems).toEqual([]);
});
