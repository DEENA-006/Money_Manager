import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions|export|import|security|household)\.[a-zA-Z0-9_.]+\b/;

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

test.describe("Phase 6 — Security, Backup, Privacy & Household API Protection", () => {
  test("blocks unauthenticated calls to all Phase 6 endpoints and weekly cron route", async ({
    request,
  }) => {
    const endpoints: Array<{
      method: "get" | "post" | "patch" | "delete";
      url: string;
      data?: Record<string, unknown>;
    }> = [
      { method: "get", url: "/api/security/status" },
      { method: "post", url: "/api/security/pin", data: { pin: "1234" } },
      { method: "post", url: "/api/security/pin/verify", data: { pin: "1234" } },
      { method: "post", url: "/api/security/lock" },
      { method: "get", url: "/api/security/webauthn/register" },
      { method: "get", url: "/api/security/webauthn/authenticate" },
      { method: "get", url: "/api/backup/export?format=json" },
      { method: "get", url: "/api/backup/cloud" },
      {
        method: "post",
        url: "/api/backup/restore",
        data: { payload: { version: 1 } },
      },
      { method: "get", url: "/api/household" },
      {
        method: "post",
        url: "/api/household",
        data: { name: "Test Household", currency: "INR" },
      },
      {
        method: "post",
        url: "/api/household/invite",
        data: {
          household_id: "11111111-1111-4111-8111-111111111111",
          email: "member@example.com",
        },
      },
      {
        method: "post",
        url: "/api/household/leave",
      },
      {
        method: "post",
        url: "/api/privacy/delete-all",
        data: { confirmation: "DELETE" },
      },
    ];

    for (const ep of endpoints) {
      const res = await request[ep.method](
        ep.url,
        ep.data ? { data: ep.data } : undefined
      );
      expect(
        [401, 503],
        `Expected 401/503 for ${ep.method.toUpperCase()} ${ep.url}`
      ).toContain(res.status());
    }

    const cronRes = await request.get("/api/cron/weekly-backup");
    expect(cronRes.status()).toBe(401);
  });

  test("renders PIN-reset login notice & privacy data-control links cleanly at 360px/768px/1280px", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });

    for (const url of ["/login?reset_pin=1", "/privacy"]) {
      await page.goto(url, { waitUntil: "networkidle" });
      for (const vp of [
        { width: 360, height: 800 },
        { width: 768, height: 1024 },
        { width: 1280, height: 820 },
      ]) {
        await page.setViewportSize(vp);
        await page.waitForTimeout(100);
        await assertCleanPage(page, vp.width);
      }
    }

    await page.goto("/login?reset_pin=1", { waitUntil: "networkidle" });
    await expect(
      page.getByText(
        /Re-verify your identity via email sign-in to clear your forgotten PIN/i
      )
    ).toBeVisible();

    await page.goto("/privacy", { waitUntil: "networkidle" });
    await expect(page.locator("a[href='/security']")).toBeVisible();

    for (const protectedRoute of ["/security", "/household", "/settings"]) {
      await page.goto(protectedRoute, { waitUntil: "networkidle" });
      expect(page.url()).toMatch(/\/login/);
    }

    expect(errors).toEqual([]);
  });

  test("supports /security, /household, Settings links, legacy hash redirects, More sheet, sidebar highlight & 360px-1536px layout", async ({
    page,
  }) => {
    const email = process.env.E2E_USER_EMAIL;
    const password = process.env.E2E_USER_PASSWORD;
    if (!email || !password) {
      return;
    }

    test.setTimeout(150000);
    await page.goto("/login");
    await page.getByRole("button", { name: /Use email & password/i }).click();
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/^https?:\/\/[^/]+\/(onboarding|add|today)?($|\?)/, {
      timeout: 20000,
    });
    if (page.url().includes("/onboarding")) return;

    // 1. Settings no longer contains full Security/Household sections, keeps compact card
    await page.goto("/settings", { waitUntil: "networkidle" });
    const moreCard = page.getByTestId("settings-more-pages-card");
    await expect(moreCard).toBeVisible();
    await expect(moreCard.locator("a[href='/security']")).toBeVisible();
    await expect(moreCard.locator("a[href='/household']")).toBeVisible();
    await expect(page.locator("#security")).toHaveCount(0);
    await expect(page.locator("#household")).toHaveCount(0);

    // 2. Mobile More sheet includes /security and /household links
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByRole("button", { name: "More" }).click();
    await expect(page.locator("[role='dialog'] a[href='/security']")).toBeVisible();
    await expect(page.locator("[role='dialog'] a[href='/household']")).toBeVisible();
    await page.getByRole("button", { name: /Close menu/i }).click();

    // 3. Legacy hash bookmarks redirect seamlessly
    await page.goto("/settings#security", { waitUntil: "networkidle" });
    await page.waitForURL(/\/security$/, { timeout: 10000 });
    await expect(page.getByTestId("security-page-root")).toBeVisible();

    await page.goto("/settings#household", { waitUntil: "networkidle" });
    await page.waitForURL(/\/household$/, { timeout: 10000 });
    await expect(page.getByTestId("household-page-root")).toBeVisible();

    // 4. Layout safety + active sidebar link highlight across 360px, 768px, 1280px, 1536px
    for (const route of ["/security", "/household", "/settings"]) {
      await page.goto(route, { waitUntil: "networkidle" });
      await page.setViewportSize({ width: 1280, height: 820 });
      await expect(page.locator(`aside a[href='${route}']`)).toHaveAttribute(
        "aria-current",
        "page"
      );
      for (const vp of [
        { width: 360, height: 800 },
        { width: 768, height: 1024 },
        { width: 1280, height: 820 },
        { width: 1536, height: 900 },
      ]) {
        await page.setViewportSize(vp);
        await page.waitForTimeout(120);
        await assertCleanPage(page, vp.width);
      }
    }
  });
});
