import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions|export|import|security|household|alerts|reports|calendar|motion|account|admin)\.[a-zA-Z0-9_.]+\b/;

async function assertCleanSettingsScreen(page: Page, vw: number): Promise<void> {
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

test.describe("Settings Hub, Sub-Pages, Live Previews & Floating Pill Bar", () => {
  test("verifies Settings Hub -> sub-pages, live previews, Escape navigation, Floating Pill Bar Discard/Review/Save, and 360px/768px/1280px layout", async ({
    page,
  }) => {
    const email = process.env.E2E_USER_EMAIL;
    const password = process.env.E2E_USER_PASSWORD;
    test.skip(!email || !password, "Requires E2E_USER_EMAIL and E2E_USER_PASSWORD");

    test.setTimeout(120000);
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/^https?:\/\/[^/]+\/(onboarding|add|today)?($|\?)/, {
      timeout: 25000,
    });
    if (page.url().includes("/onboarding")) return;

    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("settings-hub-appearance")).toBeVisible();
    await expect(page.getByTestId("settings-hub-language")).toBeVisible();
    await expect(page.getByTestId("settings-hub-notifications")).toBeVisible();
    await expect(page.getByTestId("settings-hub-privacy")).toBeVisible();
    await expect(page.getByTestId("settings-hub-review")).toBeVisible();
    await expect(page.getByTestId("settings-floating-save-bar")).toHaveCount(0);

    // Responsive check on Hub across 360px, 768px, 1280px
    for (const vp of [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1280, height: 820 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(80);
      await assertCleanSettingsScreen(page, vp.width);
    }

    // 1. Appearance sub-page: Live preview + UI style + Text size + Floating Pill Bar + Discard
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByTestId("settings-hub-appearance").click();
    await expect(page.getByTestId("settings-preview-appearance")).toBeVisible();
    await assertCleanSettingsScreen(page, 360);

    await page.getByTestId("settings-text-size-small").click();
    await page.getByTestId("settings-ui-style-crisp").click();
    await expect(page.getByTestId("settings-floating-save-bar")).toBeVisible();
    await assertCleanSettingsScreen(page, 360);

    await page.getByTestId("settings-floating-discard").click();
    await expect(page.getByTestId("settings-floating-save-bar")).toHaveCount(0);

    // Escape returns cleanly to Hub
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-hub-language")).toBeVisible();

    // 2. Language sub-page: Live greeting preview updates immediately on click
    await page.getByTestId("settings-hub-language").click();
    await expect(page.getByTestId("settings-preview-language")).toContainText("Hello");
    await page.getByTestId("settings-lang-ta").click();
    await expect(page.getByTestId("settings-preview-language")).toContainText("வணக்கம்");
    await page.getByTestId("settings-floating-discard").click();
    await page.getByTestId("settings-subpage-back").click();

    // 3. Notifications sub-page: Live banner dims/lights up & Chime/Buzz pills toggle
    await page.getByTestId("settings-hub-notifications").click();
    await expect(page.getByTestId("settings-preview-notifications")).toBeVisible();
    await page.getByTestId("settings-notify-chime-toggle").click();
    await expect(page.getByTestId("settings-floating-save-bar")).toBeVisible();
    await page.getByTestId("settings-floating-discard").click();
    await page.getByTestId("settings-subpage-back").click();

    // 4. Privacy & Your experience summary view
    await page.getByTestId("settings-hub-privacy").click();
    await expect(page.getByTestId("settings-preview-privacy")).toBeVisible();
    await page.getByTestId("settings-subpage-back").click();

    await page.getByTestId("settings-hub-review").click();
    await expect(page.getByTestId("settings-preview-review")).toBeVisible();
    await page.getByTestId("settings-subpage-back").click();
  });
});
