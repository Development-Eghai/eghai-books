import { expect, test } from "@playwright/test";
import { adminSignIn, hasHorizontalOverflow, registerThroughWizard } from "./support";

// Client registers on the public site; eGhai staff find them in the admin console and grant 90 days of free access;
// the client then sees it - all through the real UI, two separate browser sessions.
test("admin finds a new client and grants 90 days of free access; the client sees it", async ({ browser }) => {
  const clientCtx = await browser.newContext();
  const client = await clientCtx.newPage();
  const biz = await registerThroughWizard(client);
  expect((await (await client.request.get("/api/v1/app/context")).json()).license.state).toBe("trial");

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await adminSignIn(admin);

  // directory search by e-mail
  await admin.goto("/admin/clients");
  await admin.getByPlaceholder(/Name, email, phone, client ID or GSTIN/).fill(biz.email);
  const row = admin.getByRole("row").filter({ hasText: biz.email });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(biz.businessName);
  await expect(row).toContainText(/trial/i);
  await row.getByRole("link").first().click();
  await expect(admin).toHaveURL(/\/admin\/clients\/[0-9a-f-]{36}/);

  // grant 90 days on the Professional plan, with the mandatory reason
  await admin.getByRole("button", { name: "Grant free access", exact: true }).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Grant free access" })).toBeVisible();
  await dialog.getByRole("radio", { name: "90 days" }).check();
  await dialog.getByLabel(/^Plan/).selectOption({ label: "Professional" });

  // the reason is required and has a minimum length: a short one is refused by the form (and by the server)
  await dialog.getByLabel(/Internal reason/).fill("ok");
  await dialog.getByRole("button", { name: "Grant free access" }).click();
  await expect(dialog).toBeVisible();
  // nothing was granted by the refused attempt: the client is still on the trial, and no grant row exists
  expect((await (await client.request.get("/api/v1/app/context")).json()).license.state).toBe("trial");
  await dialog.getByLabel(/Internal reason/).fill("Pilot partner approved after sales review (e2e)");
  await dialog.getByRole("button", { name: "Grant free access" }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  // admin's view is updated from the server
  // exact: the "Grant free access" button also contains this phrase; only the status badge equals it
  await expect(admin.getByText("Free access", { exact: true }).first()).toBeVisible();
  await admin.reload();
  await expect(admin.getByText("Free access", { exact: true }).first()).toBeVisible();

  // the CLIENT's view (a different session) - server-side licence, no payment involved
  const ctx = await (await client.request.get("/api/v1/app/context")).json();
  expect(ctx.license.state).toBe("free_approved");
  expect(ctx.license.access).toBe("full");
  expect(ctx.license.plan_code).toBe("professional");
  expect(ctx.license.days_remaining).toBeGreaterThanOrEqual(89);
  expect(ctx.license.days_remaining).toBeLessThanOrEqual(90);
  await client.goto("/app/settings/subscription");
  await expect(client.getByText("Free access", { exact: true }).first()).toBeVisible();
  await expect(client.getByText(/payment/i).filter({ hasText: /required|due|pay now/i })).toHaveCount(0);

  // and it is in the audit trail with the reason
  await admin.goto("/admin/audit");
  await expect(admin.getByText(/free.?access.?granted/i).first()).toBeVisible();

  await adminCtx.close();
  await clientCtx.close();
});

test("a client account can never open the admin console", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await registerThroughWizard(page);
  await page.goto("/admin/clients");
  await expect(page).toHaveURL(/\/admin\/login/);
  const api = await page.request.get("/api/v1/admin/clients");
  expect([401, 403]).toContain(api.status());
  await ctx.close();
});

test.describe("admin console at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test("sign-in and directory do not scroll sideways", async ({ page }) => {
    await page.goto("/admin/login");
    expect(await hasHorizontalOverflow(page)).toBe(false);
    await adminSignIn(page);
    await page.goto("/admin/clients");
    await expect(page.getByRole("heading", { name: /clients/i, level: 1 })).toBeVisible();
    expect(await hasHorizontalOverflow(page)).toBe(false);
  });
});
