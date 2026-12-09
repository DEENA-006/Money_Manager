import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions|export|import|security|household|alerts)\.[a-z0-9][a-zA-Z0-9_.]+\b/;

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

test.describe("Phase 7 — Unusual Spending Alerts Security & Responsive E2E", () => {
  test("protects unusual spending endpoints and /api/cron/unusual-alerts when unauthenticated", async ({
    request,
  }) => {
    const alertsGet = await request.get("/api/alerts/unusual");
    expect([401, 503]).toContain(alertsGet.status());

    const feedbackPost = await request.post("/api/alerts/unusual/feedback", {
      data: {
        alertId: "11111111-1111-4111-8111-111111111111",
        action: "normal",
      },
    });
    expect([401, 503]).toContain(feedbackPost.status());

    const cronGet = await request.get("/api/cron/unusual-alerts");
    expect(cronGet.status()).toBe(401);

    const cronPost = await request.post("/api/cron/unusual-alerts");
    expect(cronPost.status()).toBe(401);
  });

  test("renders Settings unusual spending controls & Dashboard cleanly across 360px/768px/1280px", async ({
    page,
  }) => {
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

    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("unusual-alerts-toggle")).toBeVisible();
    await expect(page.getByTestId("unusual-sensitivity-low")).toBeVisible();
    await expect(page.getByTestId("unusual-sensitivity-medium")).toBeVisible();
    await expect(page.getByTestId("unusual-sensitivity-high")).toBeVisible();
    await expect(page.getByTestId("unusual-alerts-push-toggle")).toBeVisible();

    for (const vp of [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1280, height: 820 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(120);
      await assertCleanLayout(page, vp.width);
    }

    await page.goto("/", { waitUntil: "networkidle" });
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
