import { expect, test, type Page } from "@playwright/test";

const KNOWN_KEY_RE =
  /\b(app|common|sync|nav|topbar|validation|auth|onboarding|add|today|history|recurring|settings|home|dashboard|comingSoon|privacy|categories|installGuide|push|reminders|analytics|decisions|export|import)\.[a-zA-Z0-9_.]+\b/;

async function assertCleanResponsivePage(page: Page, vw: number): Promise<void> {
  const report = await page.evaluate((viewWidth) => {
    const htmlOverflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const wideEls = htmlOverflow
      ? Array.from(document.querySelectorAll("body *"))
          .map((el) => {
            const r = el.getBoundingClientRect();
            const isLeaf =
              el.children.length === 0 ||
              el.tagName === "SELECT" ||
              el.tagName === "INPUT" ||
              el.tagName === "BUTTON";
            return isLeaf && r.right > viewWidth + 1
              ? {
                  right: Math.round(r.right),
                  desc: `${el.tagName}#${el.id}.${String(el.className).slice(0, 32)}: right=${Math.round(r.right)},w=${Math.round(r.width)}`,
                }
              : null;
          })
          .filter((x): x is { right: number; desc: string } => x !== null)
          .sort((a, b) => b.right - a.right)
          .slice(0, 8)
          .map((x) => x.desc)
      : [];
    const mainText = document.querySelector("main")?.innerText ?? "";

    const allCards = Array.from(
      document.querySelectorAll("main .card-soft-surface, main .card-gold-surface")
    ).filter(
      (el) =>
        !el.querySelector(".card-soft-surface, .card-gold-surface") &&
        el instanceof HTMLElement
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

    return { htmlOverflow, wideEls, mainText, overlaps };
  }, vw);

  expect(
    report.htmlOverflow,
    `Horizontal overflow at ${vw}px: ${report.wideEls.join(", ")}`
  ).toBe(false);
  expect(report.mainText).not.toMatch(/\b(Infinity|NaN)\b/);
  expect(report.mainText).not.toMatch(KNOWN_KEY_RE);
  expect(report.overlaps, `Overlapping cards at ${vw}px`).toEqual([]);
}

test.describe("Phase 5 API Security — Receipts & Import Endpoints", () => {
  test("protects receipts and import routes against unauthenticated access", async ({
    request,
    page,
  }) => {
    const fakeTxId = "11111111-1111-4111-8111-111111111111";
    const fakeBatchId = "22222222-2222-4222-8222-222222222222";

    const getReceipts = await request.get(`/api/transactions/${fakeTxId}/receipts`);
    expect([401, 503]).toContain(getReceipts.status());

    const getMappings = await request.get("/api/import/mappings");
    expect([401, 503]).toContain(getMappings.status());

    const postCommit = await request.post("/api/import/commit", {
      data: {
        source: "upi_bank",
        rows: [
          {
            tx_date: "2026-12-07",
            amount: "100.00",
            type: "expense",
            item: "Tea",
          },
        ],
      },
    });
    expect([401, 503]).toContain(postCommit.status());

    const postUndo = await request.post(`/api/import/undo/${fakeBatchId}`);
    expect([401, 503]).toContain(postUndo.status());

    await page.goto("/import", { waitUntil: "networkidle" });
    expect(page.url()).toMatch(/\/(login|import)/);
  });
});

test.describe("Phase 5 Authenticated Screens & Layout E2E", () => {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  test.skip(!email || !password, "Requires E2E_USER_EMAIL and E2E_USER_PASSWORD");

  test("verifies /add, /history, /import, and /settings across 360px/768px/1280px", async ({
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

    await page.goto("/history", { waitUntil: "networkidle" });
    await expect(page.locator("a[href='/import']")).toBeVisible();

    for (const route of ["/add", "/history", "/import", "/settings"]) {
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
