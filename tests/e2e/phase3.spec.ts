import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics)\.[a-zA-Z0-9_.]+\b/;

async function assertAnalyticsLayoutIntegrity(
  page: Page,
  expectedWidth: number
): Promise<void> {
  const report = await page.evaluate((vw) => {
    const htmlOverflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;

    const main = document.querySelector("main");
    const mainText = main?.innerText ?? "";

    // Check leaf cards (.card-soft-surface that don't contain nested .card-soft-surface)
    const allCards = Array.from(
      document.querySelectorAll("main .card-soft-surface")
    ).filter(
      (el) => !el.querySelector(".card-soft-surface") && el instanceof HTMLElement
    ) as HTMLElement[];

    const boxes = allCards
      .map((el, idx) => {
        const rect = el.getBoundingClientRect();
        return {
          idx,
          tag: el.tagName,
          label:
            el.getAttribute("aria-label") ||
            el.querySelector("h2")?.textContent?.trim() ||
            el.textContent?.trim().slice(0, 24) ||
            `card-${idx}`,
          left: Math.round(rect.left),
          top: Math.round(rect.top),
          right: Math.round(rect.right),
          bottom: Math.round(rect.bottom),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      })
      .filter((b) => b.width > 0 && b.height > 0);

    const overlaps: Array<{ a: string; b: string }> = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const separated =
          a.right <= b.left + 1 ||
          b.right <= a.left + 1 ||
          a.bottom <= b.top + 1 ||
          b.bottom <= a.top + 1;
        if (!separated) {
          overlaps.push({ a: a.label, b: b.label });
        }
      }
    }

    const narrowChartCards = boxes.filter(
      (b) => b.tag === "SECTION" && b.width < Math.min(280, vw - 48)
    );

    const pickerBtn = document.querySelector(
      '[data-testid="period-picker-button"]'
    ) as HTMLElement | null;
    const pickerRect = pickerBtn?.getBoundingClientRect();
    const nativePickerInput = pickerBtn?.parentElement?.querySelector(
      'input[type="date"], input[type="month"]'
    ) as HTMLElement | null;
    const nativeStyle = nativePickerInput
      ? window.getComputedStyle(nativePickerInput)
      : null;

    const momScroll = document.querySelector(
      '[data-testid="month-comparison-scroll"]'
    ) as HTMLElement | null;
    const momCard = momScroll?.closest(".card-soft-surface") as HTMLElement | null;
    const momCardRight = momCard
      ? Math.round(momCard.getBoundingClientRect().right)
      : null;

    return {
      htmlOverflow,
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      mainText,
      cardCount: boxes.length,
      overlaps,
      narrowChartCards,
      pickerHeight: pickerRect ? Math.round(pickerRect.height) : 0,
      nativePickerHidden:
        !nativePickerInput ||
        nativeStyle?.opacity === "0" ||
        nativeStyle?.pointerEvents === "none",
      momCardFitsViewport: momCardRight === null || momCardRight <= vw + 2,
    };
  }, expectedWidth);

  expect(report.htmlOverflow, `Horizontal overflow at ${expectedWidth}px`).toBe(false);
  expect(report.mainText).not.toMatch(/\b(Infinity|NaN)\b/);
  expect(report.mainText).not.toMatch(KNOWN_KEY_RE);
  expect(report.cardCount).toBeGreaterThanOrEqual(4);
  expect(report.overlaps, `Overlapping cards at ${expectedWidth}px`).toEqual([]);
  expect(report.narrowChartCards, `Squeezed chart cards at ${expectedWidth}px`).toEqual(
    []
  );
  expect(report.pickerHeight).toBeGreaterThanOrEqual(44);
  expect(report.nativePickerHidden).toBe(true);
  expect(report.momCardFitsViewport).toBe(true);
}

test.describe("Phase 3 Analytics API Security & Redirects", () => {
  test("protects /api/analytics unauthenticated, sets smooth scroll behavior attribute, and redirects analytics placeholder", async ({
    request,
    page,
  }) => {
    const res = await request.get("/api/analytics?mode=month");
    expect(res.status()).toBe(401);

    await page.goto("/coming-soon?feature=analytics", {
      waitUntil: "networkidle",
    });
    expect(page.url()).toMatch(/\/(analytics|login)/);

    const scrollBehaviorAttr = await page.evaluate(
      () => document.documentElement.dataset.scrollBehavior
    );
    expect(scrollBehaviorAttr).toBe("smooth");
  });
});

test.describe("Phase 3 Dashboard Controls, Analytics & Cross-Page Parity E2E", () => {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  test.skip(!email || !password, "Requires E2E_USER_EMAIL and E2E_USER_PASSWORD");

  test("verifies /analytics layout, translations across en/ta/hi, Gold dark & Green light themes across 360px/768px/1280px/1536px without overlap or overflow", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120000);

    await page.goto("/login");
    await page.getByRole("button", { name: /Use email & password/i }).click();
    await page.getByLabel("Email address").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/^https?:\/\/[^/]+\/(onboarding|add|today)?($|\?)/, {
      timeout: 20000,
    });

    if (page.url().includes("/onboarding")) {
      return;
    }

    // 1. Dashboard at 360px: Day | Week | Month switcher & Needs vs Wants visible with zero overflow or raw keys
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/");
    await expect(page.getByTestId("period-tab-month")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Needs vs Wants" })).toBeVisible();

    await page.getByTestId("period-tab-week").click();
    await expect(page.getByRole("heading", { name: "Spend this week" })).toBeVisible();

    await page.getByTestId("period-tab-day").click();
    await expect(page.getByRole("heading", { name: "Today's Spend" })).toBeVisible();

    await page.getByTestId("period-tab-month").click();
    await expect(page.getByRole("region", { name: "Total Balance" })).toBeVisible();

    const dashCheck = await page.evaluate(() => ({
      overflow:
        document.documentElement.scrollWidth > document.documentElement.clientWidth,
      text: document.querySelector("main")?.innerText ?? "",
    }));
    expect(dashCheck.overflow).toBe(false);
    expect(dashCheck.text).not.toMatch(KNOWN_KEY_RE);

    // 2. Real Analytics page in Gold Dark & desktop/tablet/mobile breakpoints
    await page.goto("/analytics");
    await expect(page.getByRole("heading", { name: "Analytics" })).toBeVisible();
    await expect(page.getByTestId("analytics-kpi-strip")).toBeVisible();
    await expect(page.getByTestId("month-comparison-table")).toBeVisible();

    await page.evaluate(() => {
      document.documentElement.classList.add("dark");
      document.documentElement.dataset.palette = "gold";
    });

    for (const vp of [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1280, height: 820 },
      { width: 1536, height: 960 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(150);
      await assertAnalyticsLayoutIntegrity(page, vp.width);
    }

    await testInfo.attach("analytics-gold-dark-1280.png", {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });

    // Switch Day & Week modes at 360px & 1280px (Green Light + Gold Dark)
    await page.evaluate(() => {
      document.documentElement.classList.remove("dark");
      document.documentElement.dataset.palette = "green";
    });
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByTestId("period-tab-week").click();
    await expect(page.getByText("Week vs previous week")).toBeVisible();
    await assertAnalyticsLayoutIntegrity(page, 360);

    await page.getByTestId("period-tab-day").click();
    await expect(page.getByText("Day entries timeline")).toBeVisible();
    await assertAnalyticsLayoutIntegrity(page, 360);

    await page.setViewportSize({ width: 1280, height: 820 });
    await assertAnalyticsLayoutIntegrity(page, 1280);

    // Check Tamil & Hindi on /analytics cleanly
    for (const loc of ["ta", "hi"] as const) {
      await page.evaluate((l) => {
        window.localStorage.setItem("mm_locale", l);
      }, loc);
      await page.reload({ waitUntil: "networkidle" });
      await expect(page.getByTestId("analytics-kpi-strip")).toBeVisible();

      for (const tab of [
        "period-tab-month",
        "period-tab-week",
        "period-tab-day",
      ] as const) {
        await page.getByTestId(tab).click();
        await page.waitForTimeout(120);
        await assertAnalyticsLayoutIntegrity(page, 1280);
      }

      await page.setViewportSize({ width: 360, height: 800 });
      await page.getByTestId("period-tab-month").click();
      await assertAnalyticsLayoutIntegrity(page, 360);
      await page.setViewportSize({ width: 1280, height: 820 });
    }

    // Restore English locale cleanly for subsequent checks & inspect /settings
    await page.evaluate(() => {
      window.localStorage.setItem("mm_locale", "en");
    });
    await page.reload({ waitUntil: "networkidle" });
    const sidebarAnalyticsLink = page.locator("nav[aria-label='Main navigation'] a", {
      hasText: "Analytics",
    });
    await expect(sidebarAnalyticsLink).toHaveAttribute("href", "/analytics");

    await page.goto("/settings", { waitUntil: "networkidle" });
    const settingsCheck = await page.evaluate(() => ({
      overflow:
        document.documentElement.scrollWidth > document.documentElement.clientWidth,
      text: document.querySelector("main")?.innerText ?? "",
    }));
    expect(settingsCheck.overflow).toBe(false);
    expect(settingsCheck.text).not.toMatch(KNOWN_KEY_RE);
  });
});
