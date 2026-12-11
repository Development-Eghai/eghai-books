import { expect, test, type Page } from "@playwright/test";
import { registerThroughWizard } from "./support";

async function api(page: Page, path: string, data: unknown) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "eghai_csrf")?.value ?? "";
  const r = await page.request.fetch(`/api/v1${path}`, { method: "POST", data, headers: { "X-CSRF-Token": csrf } });
  expect(r.status(), `POST ${path}: ${await r.text()}`).toBeLessThan(300);
  return r.json();
}

test("a deleted customer and product wait in the Recycle Bin and come back on Restore", async ({ page }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource.*(401|404|409)/i.test(m.text())) problems.push(`console: ${m.text()}`); });

  await registerThroughWizard(page);
  const customer = await api(page, "/app/customers", { kind: "customer", name: "Delete Me Traders", gst_treatment: "unregistered", state_code: "33" });
  const item = await api(page, "/app/items", { name: "Spare Cable", kind: "product", unit: "Nos", gst_rate: "18", sale_price: "100" });

  // ---- delete a customer from its page
  await page.goto(`/app/customers/${customer.id}`);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText(/move to the Recycle Bin/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: /delete customer/i }).click();
  await expect(page).toHaveURL(/\/app\/customers$/, { timeout: 15_000 });

  // ---- delete a product from its page
  await page.goto(`/app/inventory/products/${item.id}`);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /delete product/i }).click();
  await expect(page).toHaveURL(/\/app\/inventory\/products$/, { timeout: 15_000 });

  // ---- both are in the bin; restore the customer and it opens again
  await page.goto("/app/settings/recycle-bin");
  const row = page.getByRole("row", { name: /Delete Me Traders/ });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("row", { name: /Spare Cable/ })).toBeVisible();
  await expect(row.getByText(/more days/)).toBeVisible();
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/customers/${customer.id}$`), { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Delete Me Traders" }).first()).toBeVisible();

  // ---- the owner can delete the product for good
  await page.goto("/app/settings/recycle-bin");
  await page.getByRole("row", { name: /Spare Cable/ }).getByRole("button", { name: "Delete for good" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete for good" }).click();
  await expect(page.getByText("The Recycle Bin is empty")).toBeVisible({ timeout: 15_000 });
  expect(problems).toEqual([]);
});
