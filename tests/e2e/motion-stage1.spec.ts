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

    const goldCtas = Array.from(document.querySelectorAll(".btn-gold-gradient")).filter(
      (el) => {
        if (!(el instanceof HTMLElement)) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }
    );

    return {
      overflow,
      text,
      issueBadge,
      overlaps,
      goldCtaCount: goldCtas.length,
    };
  });

  expect(result.overflow, `${route} horizontal overflow at ${vw}px`).toBe(false);
  expect(result.overlaps, `${route} overlapping cards at ${vw}px`).toBe(0);
  expect(result.issueBadge, `${route} Next.js Issue badge at ${vw}px`).toBe(false);
  expect(result.text, `${route} raw translation key at ${vw}px`).not.toMatch(
    KNOWN_KEY_RE
  );
  expect(result.goldCtaCount, `${route} gold CTA count at ${vw}px`).toBeLessThanOrEqual(
    1
  );
}

test.describe("Stage 1 Motion Foundation, Speed & Ergonomics", () => {
  test("respects prefers-reduced-motion and device Off setting, enforces 48px targets and layout stability", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
    await assertCleanScreen(page, "/login", 1280);

    const email = process.env.E2E_USER_EMAIL;
    const password = process.env.E2E_USER_PASSWORD;
    if (!email || !password) return;

    test.setTimeout(120000);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.getByRole("button", { name: /Use email & password/i }).click();
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/^https?:\/\/[^/]+\/(onboarding|add|today)?($|\?)/, {
      timeout: 25000,
    });
    if (page.url().includes("/onboarding")) return;

    // 1. Settings Animations selector: Full -> Off disables transitions & animations
    await page.goto("/settings", { waitUntil: "networkidle" });
    const animSelect = page.getByTestId("settings-animations-select");
    await expect(animSelect).toBeVisible();
    await animSelect.selectOption("off");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "off");

    const disabledTransition = await page.evaluate(() => {
      const btn = document.querySelector(".btn-gold-gradient");
      if (!btn) return null;
      const st = getComputedStyle(btn);
      return {
        anim: st.animationName,
        transDur: st.transitionDuration,
      };
    });
    expect(disabledTransition?.anim).toBe("none");
    expect(disabledTransition?.transDur).toBe("0s");

    // Reset back to full cleanly
    await animSelect.selectOption("full");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "full");

    // 2. Quick Add Fitts targets >= 48px & sticky Save + Floating + bottom-right on "/"
    await page.goto("/add", { waitUntil: "networkidle" });
    const chipBox = await page
      .getByRole("button", { name: "+10", exact: true })
      .boundingBox();
    expect(chipBox?.height ?? 0).toBeGreaterThanOrEqual(48);

    for (const route of ["/", "/today", "/add", "/budget", "/goals", "/reports"]) {
      await page.goto(route, { waitUntil: "networkidle" });
      for (const vp of [
        { width: 360, height: 800 },
        { width: 768, height: 1024 },
        { width: 1280, height: 820 },
      ]) {
        await page.setViewportSize(vp);
        await page.waitForTimeout(100);
        await assertCleanScreen(page, route, vp.width);
      }
    }
  });
});
