import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions|export|import|security|household|alerts|reports|calendar|motion|account|admin)\.[a-zA-Z0-9_.]+\b/;

async function assertCleanPage(page: Page, vw: number): Promise<void> {
  const report = await page.evaluate((viewWidth) => {
    const htmlOverflow =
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

    const overlaps: number[] = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const sep =
          a.right <= b.left + 1 ||
          b.right <= a.left + 1 ||
          a.bottom <= b.top + 1 ||
          b.bottom <= a.top + 1;
        if (!sep) overlaps.push(i);
      }
    }

    return {
      overflow: htmlOverflow,
      overlapsCount: overlaps.length,
      text,
      vw: viewWidth,
    };
  }, vw);

  expect(report.overflow, `Horizontal overflow at ${vw}px`).toBe(false);
  expect(report.overlapsCount, `Overlapping cards at ${vw}px`).toBe(0);
  expect(report.text).not.toMatch(/\b(Infinity|NaN)\b/);
  expect(report.text).not.toMatch(KNOWN_KEY_RE);
}

test.describe("Phase 10 — Account Management, Plan Gate, Deletion Cron & Owner Admin Security", () => {
  test("protects all Phase 10 account endpoints, returns 404 for /admin API, and requires CRON_SECRET on deletion cron", async ({
    request,
    page,
  }) => {
    for (const ep of [
      { method: "get" as const, url: "/api/account/profile" },
      {
        method: "patch" as const,
        url: "/api/account/profile",
        data: { display_name: "X" },
      },
      {
        method: "post" as const,
        url: "/api/account/email",
        data: { newEmail: "a@b.com" },
      },
      {
        method: "post" as const,
        url: "/api/account/reauth",
        data: { mode: "magiclink" },
      },
      { method: "post" as const, url: "/api/account/sign-out-all" },
      { method: "get" as const, url: "/api/account/export?format=json" },
      {
        method: "post" as const,
        url: "/api/account/delete",
        data: { confirmation: "DELETE ACCOUNT" },
      },
      { method: "delete" as const, url: "/api/account/delete" },
    ]) {
      const res = await request[ep.method](
        ep.url,
        ep.data ? { data: ep.data } : undefined
      );
      expect(res.status(), `${ep.method} ${ep.url} should require auth`).toBe(401);
    }

    const adminApi = await request.get("/api/admin/metrics");
    expect(adminApi.status()).toBe(404);

    const cronUnauth = await request.get("/api/cron/account-deletions");
    expect(cronUnauth.status()).toBe(401);

    await page.goto("/account", { waitUntil: "networkidle" });
    expect(page.url()).toMatch(/\/login/);

    // Non-authenticated / non-owner visits /admin -> plain not-found page
    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page.getByText(/Page not found/i)).toBeVisible();
  });

  test("renders /account & Settings link card cleanly across 360px-1536px and keeps /admin hidden/not-found for regular users", async ({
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

    await page.goto("/settings", { waitUntil: "networkidle" });
    const moreCard = page.getByTestId("settings-more-pages-card");
    await expect(moreCard.locator("a[href='/account']")).toBeVisible();

    await page.goto("/account", { waitUntil: "networkidle" });
    await expect(page.getByTestId("account-page-root")).toBeVisible();
    await expect(page.getByTestId("account-profile-email")).toContainText(email!);
    await expect(page.locator("#reauth-password")).toHaveAttribute("type", "password");
    await page.getByTestId("toggle-reauth-pw-btn").click();
    await expect(page.locator("#reauth-password")).toHaveAttribute("type", "text");
    await page.getByTestId("toggle-reauth-pw-btn").click();
    await expect(page.locator("#reauth-password")).toHaveAttribute("type", "password");
    await expect(page.getByTestId("toggle-confirm-pw-btn")).toBeVisible();
    await expect(page.getByTestId("honest-sessions-note")).toBeVisible();
    await expect(page.locator("a[href='/admin']")).toHaveCount(0);

    for (const vp of [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1280, height: 820 },
      { width: 1536, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(100);
      await assertCleanPage(page, vp.width);
    }

    // Regular signed-in user gets 404 on /admin API and Not Found on /admin UI
    const metricsRes = await page.request.get("/api/admin/metrics");
    expect(metricsRes.status()).toBe(404);
    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page.getByText(/Page not found/i)).toBeVisible();
  });
});
