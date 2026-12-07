import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions)\.[a-zA-Z0-9_.]+\b/;

async function assertCleanResponsivePage(page: Page, vw: number): Promise<void> {
  const report = await page.evaluate(() => {
    const htmlOverflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const mainText = document.querySelector("main")?.innerText ?? "";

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
          label:
            el.getAttribute("aria-label") ||
            el.querySelector("h2")?.textContent?.trim() ||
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

    return { htmlOverflow, mainText, overlaps };
  });

  expect(report.htmlOverflow, `Horizontal overflow at ${vw}px`).toBe(false);
  expect(report.mainText).not.toMatch(/\b(Infinity|NaN)\b/);
  expect(report.mainText).not.toMatch(KNOWN_KEY_RE);
  expect(report.overlaps, `Overlapping cards at ${vw}px`).toEqual([]);
}

test.describe("Phase 4 API Security, Cron Protection & Placeholder Redirects", () => {
  test("protects Phase 4 endpoints and cron/due-reminders when unauthenticated and redirects replaced placeholders", async ({
    request,
    page,
  }) => {
    for (const ep of [
      "/api/budgets",
      "/api/goals",
      "/api/planned-expenses",
      "/api/loans",
      "/api/dues",
      "/api/decisions/summary",
      "/api/cron/due-reminders",
    ]) {
      const res = await request.get(ep);
      expect([401, 503]).toContain(res.status());
    }

    for (const [feature, target] of [
      ["budget", "/budget"],
      ["goals", "/goals"],
      ["balance", "/balance"],
    ] as const) {
      await page.goto(`/coming-soon?feature=${feature}`, { waitUntil: "networkidle" });
      expect(page.url()).toMatch(new RegExp(`(${target}|/login)`));
    }
  });
});

test.describe("Phase 4 Authenticated Decision Tools Screens & Layout E2E", () => {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  test.skip(!email || !password, "Requires E2E_USER_EMAIL and E2E_USER_PASSWORD");

  test("verifies /budget, /goals, /balance, /dues, Dashboard Quick Actions without Soon tags across 360px/768px/1280px", async ({
    page,
  }) => {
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

    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto("/", { waitUntil: "networkidle" });

    // Placeholder Soon tags removed and links point to real routes
    await expect(page.getByText("Soon")).toHaveCount(0);
    await expect(
      page.locator("nav[aria-label='Main navigation'] a[href='/budget']")
    ).toHaveCount(1);
    await expect(
      page.locator("nav[aria-label='Main navigation'] a[href='/goals']")
    ).toHaveCount(1);
    await expect(
      page.locator("nav[aria-label='Main navigation'] a[href='/balance']")
    ).toHaveCount(1);
    await expect(
      page.locator("nav[aria-label='Main navigation'] a[href='/dues']")
    ).toHaveCount(1);

    for (const route of ["/budget", "/goals", "/balance", "/dues"]) {
      await page.goto(route, { waitUntil: "networkidle" });
      for (const vp of [
        { width: 360, height: 800 },
        { width: 768, height: 1024 },
        { width: 1280, height: 820 },
      ]) {
        await page.setViewportSize(vp);
        await page.waitForTimeout(120);
        await assertCleanResponsivePage(page, vp.width);
      }
    }
  });
});
