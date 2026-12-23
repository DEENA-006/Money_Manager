import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions|export|import|security|household|alerts|reports|calendar)\.[a-z0-9][a-zA-Z0-9_.]+\b/;

async function assertCleanScreen(page: Page, route: string, vw: number): Promise<void> {
  const result = await page.evaluate(() => {
    const overflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const text = document.querySelector("main")?.innerText ?? "";
    const issueBadge = Array.from(document.querySelectorAll("button, div")).some((el) =>
      /\b\d+\s+Issues?\b/i.test(el.textContent ?? "")
    );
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

    return { overflow, text, issueBadge, overlaps };
  });

  expect(result.overflow, `${route} horizontal overflow at ${vw}px`).toBe(false);
  expect(result.overlaps, `${route} overlapping cards at ${vw}px`).toBe(0);
  expect(result.issueBadge, `${route} Next.js Issue badge at ${vw}px`).toBe(false);
  expect(result.text, `${route} raw translation key at ${vw}px`).not.toMatch(
    KNOWN_KEY_RE
  );
}

test.describe("Stage 2 Motion: Core Interactions, Origin Menus, Rolling & View Transitions", () => {
  test("verifies sliding period indicator, origin menus with focus restore, FAB Quick Add & row edit dialogs, CLS, and Off mode", async ({
    page,
  }) => {
    const email = process.env.E2E_USER_EMAIL;
    const password = process.env.E2E_USER_PASSWORD;
    test.skip(!email || !password, "Requires E2E_USER_EMAIL and E2E_USER_PASSWORD");

    test.setTimeout(120000);

    // Sign in cleanly
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByLabel("Email address").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/^https?:\/\/[^/]+\/(onboarding|add|today)?($|\?)/, {
      timeout: 25000,
    });
    if (page.url().includes("/onboarding")) return;

    // Ensure Animations = Full first
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("settings-hub-appearance").click();
    await page.getByTestId("settings-animations-select").selectOption("full");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "full");

    // 1. Dashboard desktop: sliding period indicator + low CLS + clean layout
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto("/", { waitUntil: "networkidle" });

    await page.evaluate(() => {
      (window as unknown as { __mmCls?: number }).__mmCls = 0;
      const obs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const ls = entry as PerformanceEntry & {
            value?: number;
            hadRecentInput?: boolean;
          };
          if (!ls.hadRecentInput && typeof ls.value === "number") {
            (window as unknown as { __mmCls: number }).__mmCls += ls.value;
          }
        }
      });
      obs.observe({ type: "layout-shift", buffered: false });
    });

    const indicator = page.getByTestId("period-sliding-indicator");
    await expect(indicator).toBeVisible();
    await expect(indicator).toHaveCSS("transform", /matrix|translate/);

    // Switch Day -> Week -> Month
    await page.getByRole("button", { name: "Day", exact: true }).click();
    await page.waitForTimeout(150);
    const dayTransform = await indicator.evaluate(
      (el) => (el as HTMLElement).style.transform
    );
    expect(dayTransform).toBe("translateX(0%)");

    await page.getByRole("button", { name: "Week", exact: true }).click();
    await page.waitForTimeout(150);
    const weekTransform = await indicator.evaluate(
      (el) => (el as HTMLElement).style.transform
    );
    expect(weekTransform).toBe("translateX(100%)");

    await page.getByRole("button", { name: "Month", exact: true }).click();
    await page.waitForTimeout(150);
    const monthTransform = await indicator.evaluate(
      (el) => (el as HTMLElement).style.transform
    );
    expect(monthTransform).toBe("translateX(200%)");

    // Verify no layout shift accumulated from period switching
    const clsAfterSwitch = await page.evaluate(
      () => (window as unknown as { __mmCls?: number }).__mmCls ?? 0
    );
    expect(clsAfterSwitch).toBeLessThan(0.05);

    // 2. Origin-aware Account Menu + Escape closes & returns focus
    const accountBtn = page.getByRole("button", { name: "Account menu" });
    await accountBtn.click();
    const userMenu = page
      .locator("header [role='menu'], header .mm-origin-menu")
      .first();
    await expect(userMenu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(userMenu).toBeHidden();
    await expect(accountBtn).toBeFocused();

    // 3. Origin-aware Floating '+' -> Quick Add sheet -> Escape closes & restores focus to '+'
    const fab = page.getByTestId("floating-add-btn");
    await fab.click();
    const sheetDialog = page.getByRole("dialog");
    await expect(sheetDialog).toBeVisible();
    const sheetPanel = sheetDialog.getByTestId("quick-add-sheet-panel");
    await expect(sheetPanel).toHaveClass(/mm-origin-sheet/);
    await page.keyboard.press("Escape");
    await expect(sheetDialog).toBeHidden();
    await expect(fab).toBeFocused();

    await assertCleanScreen(page, "/", 1280);

    // 4. Mobile 360px: clean responsive + More bottom sheet Escape restores focus
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(100);
    await assertCleanScreen(page, "/", 360);

    const moreBtn = page.getByRole("button", { name: "More", exact: true });
    await moreBtn.click();
    const moreDialog = page.getByRole("dialog");
    await expect(moreDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(moreDialog).toBeHidden();
    await expect(moreBtn).toBeFocused();

    // 5. Today / History row edit modal opens smoothly & Escape closes back
    await page.goto("/history", { waitUntil: "networkidle" });
    await assertCleanScreen(page, "/history", 360);
    const firstEditBtn = page.getByRole("button", { name: /^Edit /i }).first();
    if ((await firstEditBtn.count()) > 0) {
      await firstEditBtn.click();
      const editDialog = page.getByRole("dialog");
      await expect(editDialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(editDialog).toBeHidden();
    }

    // 6. Animations = Off removes CSS transitions & animations completely
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("settings-hub-appearance").click();
    await page.getByTestId("settings-animations-select").selectOption("off");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "off");

    await page.goto("/", { waitUntil: "networkidle" });
    const offStyles = await page.evaluate(() => {
      const ind = document.querySelector(
        '[data-testid="period-sliding-indicator"]'
      ) as HTMLElement | null;
      const fabEl = document.querySelector(
        '[data-testid="floating-add-btn"]'
      ) as HTMLElement | null;
      return {
        indDur: ind ? getComputedStyle(ind).transitionDuration : null,
        fabDur: fabEl ? getComputedStyle(fabEl).transitionDuration : null,
        fabAnim: fabEl ? getComputedStyle(fabEl).animationName : null,
      };
    });
    expect(offStyles.indDur).toBe("0s");
    expect(offStyles.fabDur).toBe("0s");
    expect(offStyles.fabAnim).toBe("none");

    // Reset back to Full cleanly
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("settings-hub-appearance").click();
    await page.getByTestId("settings-animations-select").selectOption("full");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "full");
  });
});
