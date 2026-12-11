import { expect, test } from "@playwright/test";
import { hasHorizontalOverflow } from "./support";

test.describe("public website", () => {
  test("home page renders with a single h1 and a working call to action", async ({ page }) => {
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await page.getByRole("link", { name: /start (your )?free trial/i }).first().click();
    await expect(page).toHaveURL(/\/register/);
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  });

  test("pricing shows exactly the plans the API serves - nothing hard-coded", async ({ page, request }) => {
    const api = await (await request.get("/api/v1/public/plans")).json();
    const plans = (api.plans ?? api.items ?? api) as { name: string }[];
    expect(plans.length).toBeGreaterThanOrEqual(5);
    await page.goto("/pricing");
    for (const p of plans) await expect(page.getByText(p.name, { exact: true }).first()).toBeVisible();
    // enterprise has no public price: it must say so rather than show a number
    await expect(page.getByRole("link", { name: /contact/i }).first()).toBeVisible();
  });

  test("no invented social proof anywhere on the marketing pages", async ({ page }) => {
    for (const path of ["/", "/features", "/pricing", "/about", "/demo"]) {
      await page.goto(path);
      // the About page states, honestly, that it publishes none of these - that sentence is the one allowed mention
      const text = (await page.locator("body").innerText()).toLowerCase().replace(/we do not publish testimonials[^.]*\./g, "");
      for (const banned of ["testimonial", "trusted by", "customers love", "5-star", "★", "iso 27001", "soc 2", "99.9%"]) {
        expect(text, `${path} contains "${banned}"`).not.toContain(banned);
      }
    }
  });

  test("no page promises features that do not exist or says anything is coming later", async ({ page }) => {
    for (const path of ["/", "/features", "/pricing", "/industries", "/industries/retail", "/demo", "/about", "/faq", "/help", "/developers", "/contact", "/terms", "/privacy", "/refund-policy", "/data-protection"]) {
      await page.goto(path);
      const text = await page.locator("body").innerText();
      expect(text, `${path} has a status promise`).not.toMatch(/coming soon|in development|later release|not available yet|released in stages|available now/i);
    }
  });

  test("it says plainly that GST filing and e-invoicing are not provided", async ({ page }) => {
    await page.goto("/faq");
    await page.getByText("Does eGhai Books file GST returns or generate e-invoices?").click();   // answers are collapsed by default
    await expect(page.getByText(/^No\. eGhai Books does not file GST returns/i)).toBeVisible();
  });

  test("unknown URLs are a real 404", async ({ page }) => {
    const res = await page.goto("/definitely-not-a-page");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("protected areas send signed-out visitors to the right sign-in", async ({ page }) => {
    await page.goto("/app");
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login/);
  });
});

test.describe("mobile layout (375px)", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  const routes = ["/", "/features", "/pricing", "/industries", "/industries/retail", "/demo", "/about", "/contact", "/faq", "/help", "/developers",
    "/privacy", "/terms", "/login", "/register", "/forgot-password", "/admin/login"];
  for (const route of routes) {
    test(`no sideways scrolling on ${route}`, async ({ page }) => {
      await page.goto(route);
      await expect(page.locator("main, form, body").first()).toBeVisible();
      expect(await hasHorizontalOverflow(page)).toBe(false);
    });
  }
});
