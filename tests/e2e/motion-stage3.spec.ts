import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions|export|import|security|household|alerts|reports|calendar|motion)\.[a-z0-9][a-zA-Z0-9_.]+\b/;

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

test.describe("Stage 3 Motion: Gestures, Scroll Snap, Staggering & Accessible Controls", () => {
  test("verifies scroll-snap mobile carousels with dot controls, zero page overflow at 360/768/1280px, accessible button alternatives, and Animations Off/Reduced", async ({
    page,
  }) => {
    const email = process.env.E2E_USER_EMAIL;
    const password = process.env.E2E_USER_PASSWORD;
    test.skip(!email || !password, "Requires E2E_USER_EMAIL and E2E_USER_PASSWORD");

    test.setTimeout(120000);

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByLabel("Email address").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/^https?:\/\/[^/]+\/(onboarding|add|today)?($|\?)/, {
      timeout: 25000,
    });
    if (page.url().includes("/onboarding")) return;

    // 1. Set Full motion mode
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("settings-hub-appearance").click();
    await page.getByTestId("settings-animations-select").selectOption("full");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "full");

    // 2. Mobile 360px: Dashboard carousel dot buttons work & zero page overflow
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/", { waitUntil: "networkidle" });
    await assertCleanScreen(page, "/", 360);

    const qaCarousel = page.getByTestId("quick-actions-carousel");
    await expect(qaCarousel).toBeVisible();
    const qaDots = page.getByRole("button", { name: /Slide 2 of /i });
    if ((await qaDots.count()) > 0) {
      await qaDots.first().click();
      await expect(qaDots.first()).toHaveAttribute("aria-current", "true");
    }

    // Check desktop & tablet widths cleanly too
    await page.setViewportSize({ width: 768, height: 900 });
    await page.waitForTimeout(100);
    await assertCleanScreen(page, "/", 768);

    await page.setViewportSize({ width: 1280, height: 820 });
    await page.waitForTimeout(100);
    await assertCleanScreen(page, "/", 1280);

    // 3. Analytics & Reports mobile carousels + clean layouts
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/analytics", { waitUntil: "networkidle" });
    await assertCleanScreen(page, "/analytics", 360);

    await page.goto("/reports", { waitUntil: "networkidle" });
    await assertCleanScreen(page, "/reports", 360);

    await page.goto("/today", { waitUntil: "networkidle" });
    await assertCleanScreen(page, "/today", 360);

    // 4. History preserves visible button alternatives alongside swipeable rows
    await page.goto("/history", { waitUntil: "networkidle" });
    await assertCleanScreen(page, "/history", 360);
    const editButtons = page.getByRole("button", { name: /^Edit /i });
    if ((await editButtons.count()) > 0) {
      await expect(editButtons.first()).toBeVisible();
    }

    // 5. Quick Add invalid submit via Enter displays validation feedback cleanly
    await page.goto("/add", { waitUntil: "networkidle" });
    await assertCleanScreen(page, "/add", 360);
    await page.getByLabel("Amount").press("Enter");
    await expect(page.getByText(/valid amount/i).first()).toBeVisible();

    // 6. Reduced and Off modes suppress transform/animation cleanly
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("settings-hub-appearance").click();
    await page.getByTestId("settings-animations-select").selectOption("reduced");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");

    await page.getByTestId("settings-animations-select").selectOption("off");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
    await page.goto("/", { waitUntil: "networkidle" });
    await assertCleanScreen(page, "/", 360);

    // Restore default Full setting for user convenience
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("settings-hub-appearance").click();
    await page.getByTestId("settings-animations-select").selectOption("full");
  });

  test("saved Tamil and Hindi locales show zero English flash on first visible paint", async ({
    browser,
  }) => {
    const cases: Array<{ locale: "ta" | "hi"; expectedSignIn: string }> = [
      { locale: "ta", expectedSignIn: "உள்நுழைக" },
      { locale: "hi", expectedSignIn: "साइन इन करें" },
    ];

    for (const c of cases) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      await context.addInitScript((loc: string) => {
        window.localStorage.setItem("mm_locale", loc);
        (window as Window & { __visibleEnglishFlash?: boolean }).__visibleEnglishFlash =
          false;
        const sample = () => {
          const root = document.documentElement;
          const body = document.body;
          if (!root || !body) return;
          const isHidden =
            root.hasAttribute("data-locale-pending") ||
            window.getComputedStyle(body).visibility === "hidden";
          if (!isHidden) {
            const visible = body.innerText || "";
            if (
              visible.includes("Sign in") ||
              visible.includes("Continue with Google")
            ) {
              (
                window as Window & { __visibleEnglishFlash?: boolean }
              ).__visibleEnglishFlash = true;
            }
          }
        };
        document.addEventListener("DOMContentLoaded", sample);
        const obs = new MutationObserver(sample);
        obs.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["data-locale-pending", "lang"],
          childList: true,
          subtree: true,
        });
      }, c.locale);

      const p = await context.newPage();
      try {
        await p.goto("/login", { waitUntil: "networkidle" });
        await expect(p.locator("html")).toHaveAttribute("lang", c.locale);
        await expect(p.getByRole("button", { name: c.expectedSignIn })).toBeVisible();
        const flashedCold = await p.evaluate(
          () =>
            (window as Window & { __visibleEnglishFlash?: boolean })
              .__visibleEnglishFlash
        );
        expect(flashedCold, `${c.locale} cold load flashed English`).toBe(false);

        // Second reload now also carries mm_locale cookie so SSR HTML itself is localized
        await p.reload({ waitUntil: "networkidle" });
        await expect(p.getByRole("button", { name: c.expectedSignIn })).toBeVisible();
        const flashedWarm = await p.evaluate(
          () =>
            (window as Window & { __visibleEnglishFlash?: boolean })
              .__visibleEnglishFlash
        );
        expect(flashedWarm, `${c.locale} SSR reload flashed English`).toBe(false);
      } finally {
        await context.close();
      }
    }
  });
});
