import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions|export|import|security|household|alerts|reports|calendar)\.[a-z0-9][a-zA-Z0-9_.]+\b/;

async function assertCleanLayout(page: Page, vw: number): Promise<void> {
  const report = await page.evaluate(() => {
    const overflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const mainText = document.querySelector("main")?.innerText ?? "";
    const cards = Array.from(
      document.querySelectorAll("main .card-soft-surface, main .card-gold-surface")
    ).filter(
      (el) =>
        !el.querySelector(".card-soft-surface, .card-gold-surface") &&
        el instanceof HTMLElement
    ) as HTMLElement[];

    const boxes = cards
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          left: Math.round(r.left),
          top: Math.round(r.top),
          right: Math.round(r.right),
          bottom: Math.round(r.bottom),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      })
      .filter((b) => b.w > 0 && b.h > 0);

    let overlaps = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const sep =
          a.right <= b.left + 1 ||
          b.right <= a.left + 1 ||
          a.bottom <= b.top + 1 ||
          b.bottom <= a.top + 1;
        if (!sep) overlaps += 1;
      }
    }

    return { overflow, mainText, overlaps };
  });

  expect(report.overflow, `Horizontal overflow at ${vw}px`).toBe(false);
  expect(report.overlaps, `Overlapping cards at ${vw}px`).toBe(0);
  expect(report.mainText).not.toMatch(/\b(Infinity|NaN)\b/);
  expect(report.mainText).not.toMatch(KNOWN_KEY_RE);
}

test.describe("Phase 8 — Reports Studio, Calendar & Scheduled Email Security/E2E", () => {
  test("protects reports, share, test-email and /api/cron/monthly-report endpoints when unauthenticated", async ({
    request,
  }) => {
    const reportsGet = await request.get(
      "/api/reports?tab=month&dateFrom=2026-12-01&dateTo=2026-12-31"
    );
    expect([401, 503]).toContain(reportsGet.status());

    const viewsGet = await request.get("/api/reports/views");
    expect([401, 503]).toContain(viewsGet.status());

    const sharePost = await request.post("/api/reports/share", {
      data: { title: "Test" },
    });
    expect([401, 503]).toContain(sharePost.status());

    const testEmailPost = await request.post("/api/reports/test-email");
    expect([401, 503]).toContain(testEmailPost.status());

    const invalidShare = await request.get("/api/reports/share/not-a-valid-token");
    expect([404, 503]).toContain(invalidShare.status());

    const cronGet = await request.get("/api/cron/monthly-report");
    expect(cronGet.status()).toBe(401);

    const cronPost = await request.post("/api/cron/monthly-report");
    expect(cronPost.status()).toBe(401);
  });

  test("renders /shared/report/invalid safely and checks /reports, /calendar & /settings across 360px/768px/1280px", async ({
    page,
  }) => {
    await page.goto("/shared/report/invalid-token", { waitUntil: "networkidle" });
    await assertCleanLayout(page, 360);

    const email = process.env.E2E_USER_EMAIL;
    const password = process.env.E2E_USER_PASSWORD;
    if (!email || !password) {
      await page.goto("/login", { waitUntil: "networkidle" });
      await assertCleanLayout(page, 360);
      return;
    }

    test.setTimeout(120000);
    await page.goto("/login");
    await page.getByRole("button", { name: /Use email & password/i }).click();
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/^https?:\/\/[^/]+\/(onboarding|add|today)?($|\?)/, {
      timeout: 20000,
    });
    if (page.url().includes("/onboarding")) return;

    await page.goto("/reports", { waitUntil: "networkidle" });
    await expect(page.getByTestId("reports-as-of")).toBeVisible();
    await expect(page.getByTestId("reports-kpi-strip")).toBeVisible();
    for (const mode of ["day", "week", "month"] as const) {
      await page.getByTestId(`reports-tab-${mode}`).click();
      await page.waitForTimeout(100);
    }

    for (const vp of [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1280, height: 820 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(120);
      await assertCleanLayout(page, vp.width);
    }

    await page.goto("/calendar", { waitUntil: "networkidle" });
    await expect(page.getByTestId("calendar-heatmap-grid")).toBeVisible();
    for (const vp of [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1280, height: 820 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(120);
      await assertCleanLayout(page, vp.width);
    }

    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("monthly-report-email-toggle")).toBeVisible();
    await expect(page.getByTestId("send-test-report-btn")).toBeVisible();
    for (const vp of [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1280, height: 820 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(120);
      await assertCleanLayout(page, vp.width);
    }
  });
});
