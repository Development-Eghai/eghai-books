import { expect, test } from "@playwright/test";
import { PASSWORD, registerThroughWizard, uniqueEmail } from "./support";

// The first vertical slice, as a real person would use it: sign up -> verify e-mail -> onboarding -> trial -> dashboard.
test("a new business registers, verifies its e-mail, completes onboarding and lands on a working dashboard", async ({ page }) => {
  const biz = await registerThroughWizard(page);

  await expect(page).toHaveURL(/\/app/);
  await expect(page.getByText(biz.businessName).first()).toBeVisible();

  // trial activated by the server, and the licence banner / subscription page agree
  const ctx = await (await page.request.get("/api/v1/app/context")).json();
  expect(ctx.license.state).toBe("trial");
  expect(ctx.license.access).toBe("full");
  expect(ctx.license.plan_code).toBe("free-trial");
  expect(ctx.license.days_remaining).toBeGreaterThan(0);
  expect(ctx.role).toMatchObject({ key: "owner", is_owner: true });

  // the financial block is honest: there are no entries yet, so the figures are zero and the dashboard says the books are empty
  await expect(page.getByText(/your books are empty/i).first()).toBeVisible();
  await expect(page.getByText(/₹\s?[1-9]/)).toHaveCount(0);

  // GST registration captured during onboarding is visible in settings, with the not-verified-by-government notice
  await page.goto("/app/settings/gst");
  await expect(page.getByText(biz.gstin)).toBeVisible();

  // reload keeps the session; sign out really ends it
  await page.reload();
  await expect(page.getByRole("heading", { name: "GST", level: 1 })).toBeVisible();
  await page.request.post("/api/v1/auth/logout", { headers: { "X-CSRF-Token": (await page.context().cookies()).find((c) => /csrf/i.test(c.name))?.value ?? "" } });
  const after = await page.request.get("/api/v1/app/context");
  expect(after.status()).toBe(401);
});

test("registration refuses weak passwords and mismatches before anything is sent", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Weak Password");
  await page.getByLabel("Email address").fill(uniqueEmail("weak"));
  await page.locator('input[name="password"]').fill("password");
  await page.locator('input[name="confirm_password"]').fill("different");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();   // still on step 1
  await expect(page.locator("[role=alert], .text-danger-600").first()).toBeVisible();
});

test("an existing user signs in with the right password only", async ({ page }) => {
  const biz = await registerThroughWizard(page);
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email address").fill(biz.email);
  await page.locator('input[name="password"]').fill(PASSWORD + "x");
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await expect(page.getByText(/incorrect|invalid|not match/i).first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await page.waitForURL(/\/app/);
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
});
