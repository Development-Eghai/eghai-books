import { expect, test } from "@playwright/test";
import { adminSignIn, registerThroughWizard } from "./support";

/**
 * The production build ships a strict Content-Security-Policy. A blocked script, style, font or connection shows up
 * only in the browser console, so we fail on any console error / page error / CSP violation on the main screens.
 */
function watch(page: import("@playwright/test").Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    // an HTTP 4xx from an API call we provoked on purpose is not a defect
    if (/status of 4\d\d/.test(t) && !/Content Security Policy/i.test(t)) return;
    problems.push(`console.error: ${t}`);
  });
  return problems;
}

test("public pages load without console errors or CSP violations", async ({ page }) => {
  const problems = watch(page);
  for (const path of ["/", "/features", "/pricing", "/industries/retail", "/demo", "/contact", "/faq", "/help", "/developers", "/privacy", "/login", "/register", "/admin/login"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(problems).toEqual([]);
});

test("the client app and the admin console load without console errors or CSP violations", async ({ browser }) => {
  const clientCtx = await browser.newContext();
  const client = await clientCtx.newPage();
  const clientProblems = watch(client);
  await registerThroughWizard(client);
  for (const path of ["/app", "/app/settings/business", "/app/settings/gst", "/app/settings/users", "/app/settings/subscription", "/app/settings/security", "/app/settings/audit", "/app/companies", "/app/sales"]) {
    await client.goto(path);
    await client.waitForLoadState("networkidle");
  }
  expect(clientProblems).toEqual([]);

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  const adminProblems = watch(admin);
  await adminSignIn(admin);
  for (const path of ["/admin", "/admin/clients", "/admin/plans", "/admin/licenses", "/admin/audit", "/admin/staff", "/admin/settings"]) {
    await admin.goto(path);
    await admin.waitForLoadState("networkidle");
  }
  expect(adminProblems).toEqual([]);
  await clientCtx.close();
  await adminCtx.close();
});
