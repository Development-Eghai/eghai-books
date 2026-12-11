import { readFileSync } from "node:fs";
import path from "node:path";
import type { APIRequestContext } from "@playwright/test";

export const PASSWORD = "Str0ng!Passw0rd#1";

/** Mod-36 GSTIN check character (same algorithm as backend/app/domain/gst.py). */
export function makeGstin(state = "33", pan = "AAAPL1234C", entity = "1"): string {
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const first14 = `${state}${pan}${entity}Z`;
  let total = 0;
  [...first14].forEach((ch, i) => {
    const product = chars.indexOf(ch) * (i % 2 === 0 ? 1 : 2);
    total += Math.floor(product / 36) + (product % 36);
  });
  return first14 + chars[(36 - (total % 36)) % 36];
}

export function uniqueEmail(prefix = "e2e"): string {
  return `${prefix}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`;
}

export function devAdmin(): { email: string; password: string } {
  // the dev super admin created by `python -m app.cli create-admin` (gitignored); tests run with cwd = e2e/
  const f = process.env.ADMIN_SECRET_FILE ?? path.resolve(process.cwd(), "..", ".dev", "admin.secret");
  const [email, password] = readFileSync(f, "utf-8").split(/\r?\n/);
  return { email: email.trim(), password: password.trim() };
}

/** Read the most recent verification OTP from the development mail outbox. */
export async function latestOtp(request: APIRequestContext, email: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const r = await request.get(`/api/dev/outbox?to=${encodeURIComponent(email)}`);
    const items = (await r.json()).items as { template: string; body: string }[];
    const mail = items.find((m) => m.template === "verify_email");
    if (mail) {
      const m = mail.body.match(/verification code:\s*(\d{6})/);
      if (m) return m[1];
    }
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error(`no verification email for ${email}`);
}

// ---------------------------------------------------------------------------------------------- UI helpers
import { expect, type Locator, type Page } from "@playwright/test";

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const rnd = (n: number, pool: string) => Array.from({ length: n }, () => pool[Math.floor(Math.random() * pool.length)]).join("");

/** A well-formed, unique PAN-shaped string (4th letter P = individual) so every test business gets its own GSTIN. */
export function randomPan(): string {
  return `${rnd(3, LETTERS)}P${rnd(1, LETTERS)}${rnd(4, "0123456789")}${rnd(1, LETTERS)}`;
}

/** Pick an option of a native <select> by (partial) visible text, or the first real option when no text is given. */
export async function chooseOption(select: Locator, text?: string): Promise<void> {
  const labels = (await select.locator("option").allTextContents()).map((t) => t.trim());
  const label = text ? labels.find((t) => t.toLowerCase().includes(text.toLowerCase())) : labels.find((t) => t && !/^select/i.test(t));
  if (!label) throw new Error(`no option matching "${text ?? "(first)"}" in [${labels.join(" | ")}]`);
  await select.selectOption({ label });
}

export interface NewBusiness { email: string; businessName: string; gstin: string; password: string }

/**
 * Drives the real 7-step registration wizard in the browser, from "Create your account" to the dashboard.
 * The only shortcut is reading the e-mail OTP from the development outbox (there is no real mailbox in dev).
 */
export async function registerThroughWizard(page: Page, opts: { email?: string; businessName?: string; plan?: RegExp } = {}): Promise<NewBusiness> {
  const email = opts.email ?? uniqueEmail("owner");
  const businessName = opts.businessName ?? `E2E Traders ${Date.now().toString(36)}`;
  const gstin = makeGstin("33", randomPan());

  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.getByLabel("Full name").fill("Ravi Kumar");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Mobile number (optional)").fill("9876543210");
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="confirm_password"]').fill(PASSWORD);
  await page.getByRole("checkbox", { name: /I agree to the/ }).check();
  await page.getByRole("button", { name: "Create account" }).click();

  // step 2: e-mail verification by one-time code
  await expect(page.getByLabel("Verification code")).toBeVisible();
  await page.getByLabel("Verification code").fill(await latestOtp(page.request, email));
  // the code form submits itself on the sixth digit; click the button only if it is still there and enabled
  const verifyButton = page.getByRole("button", { name: "Verify email" });
  await expect(async () => {
    if (await verifyButton.isEnabled().catch(() => false)) await verifyButton.click({ timeout: 1_000 }).catch(() => undefined);
    await expect(page.getByLabel("Business name")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });

  // step 3: business profile
  await expect(page.getByLabel("Business name")).toBeVisible();
  await page.getByLabel("Business name").fill(businessName);
  await chooseOption(page.getByLabel(/Constitution of business/));
  await chooseOption(page.getByLabel(/^Industry/));
  await chooseOption(page.getByLabel(/State \/ union territory/), "Tamil Nadu");
  await page.getByLabel(/^District/).fill("Chennai");
  await page.getByLabel(/City \/ town/).fill("Chennai");
  await page.getByLabel(/Address line 1/).fill("12 Anna Salai");
  await page.getByLabel(/PIN code/).fill("600002");
  await page.getByLabel(/Business phone/).fill("9876543210");
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // step 4: GST
  await expect(page.getByText("Is your business registered under GST?")).toBeVisible();
  await page.getByRole("radio", { name: /Yes, we have a GSTIN/ }).check();
  await page.getByLabel(/^GSTIN/).fill(gstin);
  await expect(page.getByText(/Format and check-digit OK/i)).toBeVisible();   // live check: format + checksum only
  await page.getByLabel(/Effective date/).fill("2024-04-01");
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // step 5: how do you work
  await expect(page.getByText("What do you sell?")).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // step 6: plan (Free Trial is preselected unless a plan is requested)
  await expect(page.getByRole("radiogroup", { name: "Plans" })).toBeVisible();
  if (opts.plan) await page.getByRole("radio", { name: opts.plan }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // step 7: review and create
  await page.getByRole("button", { name: "Create my workspace" }).click();
  await page.waitForURL(/\/app(\/|$|\?)/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible({ timeout: 30_000 });
  return { email, businessName, gstin, password: PASSWORD };
}

export async function adminSignIn(page: Page): Promise<void> {
  const { email, password } = devAdmin();
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin(\/?$|\?)/, { timeout: 30_000 });
}

/** True when the page scrolls sideways (a layout bug at narrow widths). */
export async function hasHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
}
