import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|terms|help|categories|installGuide|push|reminders|analytics|decisions|export|import|security|household|alerts|reports|calendar|motion|account|admin)\.[a-zA-Z0-9_.]+\b/;

async function collectLayoutCheck(page: Page) {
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

test.describe("Phase 9B — Accessibility, 200% Text Scaling, Multi-Language & Documentation", () => {
  test("serves /help, /privacy, and /terms without raw keys, overlaps, or overflow at 360px and 1280px", async ({
    page,
  }) => {
    test.setTimeout(90000);

    // Legacy support anchor redirects to /help
    await page.goto("/coming-soon?feature=support", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/help$/);

    // Signup page links to both /privacy and /terms
    await page.goto("/signup", { waitUntil: "networkidle" });
    await expect(page.locator("main a[href='/privacy']")).toBeVisible();
    await expect(page.locator("main a[href='/terms']")).toBeVisible();

    for (const vp of [
      { width: 360, height: 800 },
      { width: 1280, height: 820 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of [
        "/help",
        "/privacy",
        "/terms",
        "/install",
        "/login",
        "/signup",
      ]) {
        await page.goto(route, { waitUntil: "networkidle" });
        const check = await collectLayoutCheck(page);
        expect(check.overflow, `Horizontal overflow at ${vp.width} on ${route}`).toBe(
          false
        );
        expect(check.overlaps, `Card overlap at ${vp.width} on ${route}`).toEqual([]);
        expect(check.issueBadgeVisible, `Next issue badge on ${route}`).toBe(false);
        expect(check.text, `Raw translation key on ${route}`).not.toMatch(KNOWN_KEY_RE);
      }
    }

    await page.goto("/privacy", { waitUntil: "networkidle" });
    await expect(page.getByText(/Last updated: December 15, 2026/)).toBeVisible();
    await expect(
      page.getByText(/Draft - to be reviewed by a qualified professional/)
    ).toBeVisible();

    await page.goto("/terms", { waitUntil: "networkidle" });
    await expect(page.getByText(/Last updated: December 15, 2026/)).toBeVisible();
    await expect(
      page.getByText(/Draft - to be reviewed by a qualified professional/)
    ).toBeVisible();
  });

  test("handles 200% text scaling at 360px width without clipping or horizontal overflow", async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 360, height: 800 });

    for (const route of ["/help", "/privacy", "/terms", "/login", "/signup"]) {
      await page.goto(route, { waitUntil: "networkidle" });
      await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      const check = await collectLayoutCheck(page);
      expect(check.overflow, `200% text-scale overflow at 360px on ${route}`).toBe(
        false
      );
      expect(check.overlaps, `200% text-scale overlap on ${route}`).toEqual([]);
      expect(check.text).not.toMatch(KNOWN_KEY_RE);
    }
  });

  test("supports keyboard skip link, Escape focus restore, Tamil/Hindi scripts, and PWA files", async ({
    page,
    request,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto("/help", { waitUntil: "networkidle" });

    // Skip-to-main link focuses on first Tab press and activates cleanly
    await page.keyboard.press("Tab");
    const skipLink = page.locator("a[href='#main-content']");
    await expect(skipLink).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();

    // User menu opens via keyboard and restores focus cleanly on Escape
    const accountMenuBtn = page.getByRole("button", {
      name: /Account menu|கணக்கு பட்டியல்|खाता मेनू/i,
    });
    await accountMenuBtn.focus();
    await page.keyboard.press("Enter");
    const langSelect = page.locator("#desktop-locale-select");
    await expect(langSelect).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(langSelect).toBeHidden();
    await expect(accountMenuBtn).toBeFocused();

    // Hindi and Tamil scripts + font tokens via live switcher
    for (const lang of ["ta", "hi", "en"] as const) {
      await accountMenuBtn.click();
      await page.locator("#desktop-locale-select").selectOption(lang);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      const check = await collectLayoutCheck(page);
      expect(check.overflow, `${lang} overflow on /help`).toBe(false);
      expect(check.text, `${lang} raw key on /help`).not.toMatch(KNOWN_KEY_RE);
      if (lang === "ta") {
        expect(check.text).toContain("Money Manager பயனர் வழிகாட்டி");
      } else if (lang === "hi") {
        expect(check.text).toContain("Money Manager उपयोगकर्ता गाइड");
      } else {
        expect(check.text).toContain("Money Manager User Guide");
      }
      await page.keyboard.press("Escape");
    }

    const hasFontTokens = await page.evaluate(() => {
      const bodyStyle = window.getComputedStyle(document.body).fontFamily;
      return bodyStyle.length > 0;
    });
    expect(hasFontTokens).toBe(true);

    // PWA manifest and Service Worker endpoints return HTTP 200 cleanly
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    expect(manifestRes.headers()["cache-control"]).toContain("max-age=0");
    const manifestJson = await manifestRes.json();
    expect(manifestJson.icons?.length).toBeGreaterThanOrEqual(2);

    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["cache-control"]).toContain("max-age=0");
    const swBody = await swRes.text();
    expect(swBody).toContain("mm-v3");
    expect(swBody).toContain("/help");
  });
});
