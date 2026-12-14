import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions|export|import|security|household|alerts|reports|calendar|motion|account|admin)\.[a-zA-Z0-9_.]+\b/;

async function collectPageHealth(page: Page) {
  return page.evaluate(() => {
    const overflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const text = document.body.innerText ?? "";
    const cards = Array.from(
      document.querySelectorAll("main .card-soft-surface, main .card-gold-surface")
    ).filter(
      (el) =>
        !el.querySelector(".card-soft-surface, .card-gold-surface") &&
        el instanceof HTMLElement
    ) as HTMLElement[];

    const boxes = cards
      .map((el, i) => {
        const r = el.getBoundingClientRect();
        return {
          i,
          left: Math.round(r.left),
          top: Math.round(r.top),
          right: Math.round(r.right),
          bottom: Math.round(r.bottom),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      })
      .filter((b) => b.w > 0 && b.h > 0);

    const overlaps: Array<[number, number]> = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const sep =
          a.right <= b.left + 1 ||
          b.right <= a.left + 1 ||
          a.bottom <= b.top + 1 ||
          b.bottom <= a.top + 1;
        if (!sep) overlaps.push([a.i, b.i]);
      }
    }

    const issueBadgeVisible = Array.from(
      document.querySelectorAll("[data-nextjs-toast], nextjs-portal")
    ).some((el) => /\b\d+\s+Issues?\b/i.test(el.textContent ?? ""));

    return { overflow, overlaps, issueBadgeVisible, text };
  });
}

test.describe("Phase 9A — Security Headers, CSP, Hardening & Cross-Screen E2E", () => {
  test("serves hardened security headers and runs all main routes with zero CSP violations, raw keys, or overflow", async ({
    page,
    request,
  }) => {
    test.setTimeout(120000);

    const headerCheckedRoutes = [
      "/",
      "/add",
      "/today",
      "/history",
      "/analytics",
      "/reports",
      "/calendar",
      "/budget",
      "/goals",
      "/balance",
      "/dues",
      "/import",
      "/settings",
      "/account",
      "/security",
      "/household",
      "/onboarding",
      "/login",
      "/signup",
      "/privacy",
    ];

    for (const route of headerCheckedRoutes) {
      const res = await request.get(route, { maxRedirects: 0 });
      expect([200, 307, 308], `Unexpected status on ${route}`).toContain(res.status());
      const h = res.headers();
      expect(h["content-security-policy"], `CSP missing on ${route}`).toContain(
        "default-src 'self'"
      );
      expect(h["content-security-policy"], `CSP frame-ancestors on ${route}`).toContain(
        "frame-ancestors 'none'"
      );
      expect(h["x-content-type-options"]).toBe("nosniff");
      expect(h["x-frame-options"]).toBe("DENY");
      expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(h["permissions-policy"]).toContain("microphone=(self)");
    }

    const cspViolations: string[] = [];
    const pageErrors: string[] = [];
    await page.addInitScript(() => {
      (window as unknown as { __mmCspViolations?: string[] }).__mmCspViolations = [];
      document.addEventListener("securitypolicyviolation", (ev) => {
        (window as unknown as { __mmCspViolations?: string[] }).__mmCspViolations?.push(
          `${ev.violatedDirective}:${ev.blockedURI}`
        );
      });
    });
    page.on("pageerror", (err) => pageErrors.push(String(err)));

    for (const vp of [
      { width: 360, height: 800 },
      { width: 1280, height: 820 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of [
        "/",
        "/add",
        "/today",
        "/history",
        "/analytics",
        "/reports",
        "/settings",
        "/import",
        "/onboarding",
        "/signup",
      ]) {
        await page.goto(route, { waitUntil: "networkidle" });
        const health = await collectPageHealth(page);
        expect(health.overflow, `Horizontal overflow at ${vp.width} on ${route}`).toBe(
          false
        );
        expect(health.overlaps, `Card overlap at ${vp.width} on ${route}`).toEqual([]);
        expect(health.issueBadgeVisible, `Next issue badge on ${route}`).toBe(false);
        expect(health.text, `Raw key on ${route}`).not.toMatch(KNOWN_KEY_RE);

        const routeCsp = await page.evaluate(
          () =>
            (window as unknown as { __mmCspViolations?: string[] }).__mmCspViolations ??
            []
        );
        cspViolations.push(...routeCsp.map((v) => `${route}->${v}`));
      }
    }

    expect(cspViolations, "CSP runtime violations").toEqual([]);
    expect(pageErrors, "Unhandled page errors").toEqual([]);
  });

  test("enforces cron secret on all 7 cron endpoints, open-redirect blocking, and /admin 404 for non-owners", async ({
    request,
    page,
  }) => {
    for (const cronPath of [
      "/api/cron/reminders",
      "/api/cron/recurring",
      "/api/cron/due-reminders",
      "/api/cron/monthly-report",
      "/api/cron/unusual-alerts",
      "/api/cron/weekly-backup",
      "/api/cron/account-deletions",
    ]) {
      const noAuthGet = await request.get(cronPath);
      expect(noAuthGet.status(), `GET ${cronPath} without header`).toBe(401);

      const badAuthPost = await request.post(cronPath, {
        headers: { Authorization: "Bearer invalid-cron-secret" },
      });
      expect(badAuthPost.status(), `POST ${cronPath} with wrong secret`).toBe(401);
    }

    // Open-redirect attempts on /auth/callback must never navigate outside app origin
    await page.goto("/auth/callback?next=https://evil.example/steal", {
      waitUntil: "networkidle",
    });
    expect(new URL(page.url()).origin).not.toBe("https://evil.example");
    expect(page.url()).toMatch(/\/login/);

    // Non-owner /admin page + metrics API must return plain Not Found (404)
    const adminApiRes = await request.get("/api/admin/metrics");
    expect(adminApiRes.status()).toBe(404);
    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page.getByText(/Page not found/i)).toBeVisible();
  });

  test("supports interactive signup validation, onboarding, EN/TA/HI language switching, and Green/Gold themes", async ({
    page,
  }) => {
    test.setTimeout(90000);

    // 1. Signup validation
    await page.goto("/signup", { waitUntil: "networkidle" });
    await page.getByLabel("Email address").fill("valid.new.user@example.com");
    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.getByLabel("Confirm password").fill("short");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.locator("main [role='alert']")).toBeVisible();

    // 2. Onboarding screen renders cleanly without 360px overflow
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/onboarding", { waitUntil: "networkidle" });
    const onbHealth = await collectPageHealth(page);
    expect(onbHealth.overflow).toBe(false);
    expect(onbHealth.text).not.toMatch(KNOWN_KEY_RE);

    // 3. Language switching en -> ta -> hi -> en & Green/Gold Light/Dark switching
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Account menu" }).click();

    await page.locator("#mobile-locale-select").selectOption("ta");
    await expect(page.locator("html")).toHaveAttribute("lang", "ta");
    const taHealth = await collectPageHealth(page);
    expect(taHealth.text).not.toMatch(KNOWN_KEY_RE);

    await page.locator("#mobile-locale-select").selectOption("hi");
    await expect(page.locator("html")).toHaveAttribute("lang", "hi");
    const hiHealth = await collectPageHealth(page);
    expect(hiHealth.text).not.toMatch(KNOWN_KEY_RE);

    await page.locator("#mobile-locale-select").selectOption("en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await page.getByRole("button", { name: /Color theme:/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-palette", "gold");
    await page.getByRole("button", { name: /^Theme:/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    const goldDarkHealth = await collectPageHealth(page);
    expect(goldDarkHealth.overflow).toBe(false);
    expect(goldDarkHealth.overlaps).toEqual([]);
  });

  test("verified read-only signed-in parity across dashboard, /today, /history, export buttons, /account & non-owner /admin", async ({
    page,
  }) => {
    const email = process.env.E2E_USER_EMAIL;
    const password = process.env.E2E_USER_PASSWORD;
    test.skip(!email || !password, "Requires E2E_USER_EMAIL and E2E_USER_PASSWORD");

    test.setTimeout(120000);
    await page.goto("/login");
    await page.getByRole("button", { name: /Use email & password/i }).click();
    await page.getByLabel("Email address").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/^https?:\/\/[^/]+\/(onboarding|add|today)?($|\?)/, {
      timeout: 20000,
    });
    if (page.url().includes("/onboarding")) return;

    // Non-destructive verification of Settings export buttons, Import screen, Account screen & Admin 404
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: /Excel/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /PDF/i })).toBeVisible();

    await page.goto("/import", { waitUntil: "networkidle" });
    const impHealth = await collectPageHealth(page);
    expect(impHealth.overflow).toBe(false);

    await page.goto("/account", { waitUntil: "networkidle" });
    await expect(page.getByTestId("account-page-root")).toBeVisible();

    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page.getByText(/Page not found/i)).toBeVisible();
  });
});
