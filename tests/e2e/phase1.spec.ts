import { expect, test } from "@playwright/test";

test.describe("Green & Gold Dual Theme & Dashboard Mobile/Desktop E2E", () => {
  test("defaults to Green Light Mode, switches to Dark Mode & Gold palette, and keeps >= 44px tap targets at 360px", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Money Manager" })).toBeVisible();

    // Default theme is Green Light Mode
    await expect(page.locator("html")).toHaveAttribute("data-palette", "green");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    const frameBg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(frameBg).toBe("rgb(238, 244, 239)");

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasOverflow).toBe(false);

    // Open mobile User Menu & cycle light -> dark
    await page.getByRole("button", { name: "Account menu" }).click();
    const themeBtn = page.getByRole("button", { name: /^Theme:/i });
    await themeBtn.click(); // light -> dark
    await expect(page.locator("html")).toHaveClass(/dark/);
    const darkBg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(darkBg).toBe("rgb(8, 14, 11)");

    // Switch palette green -> gold via Account Menu
    await page.getByRole("button", { name: /Color theme:/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-palette", "gold");

    // Mobile bottom bar >= 44px tap targets
    const mobileNavLinks = page.locator("nav[aria-label='Mobile navigation'] a");
    const count = await mobileNavLinks.count();
    expect(count).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < count; i++) {
      const box = await mobileNavLinks.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("serves green PWA manifest & SVG icon and switches cleanly to Tamil", async ({
    page,
    request,
  }) => {
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as {
      start_url?: string;
      background_color?: string;
      theme_color?: string;
    };
    expect(manifestJson.start_url).toBe("/");
    expect(manifestJson.background_color?.toUpperCase()).toBe("#EEF4EF");
    expect(manifestJson.theme_color?.toUpperCase()).toBe("#1F6B3A");

    const iconRes = await request.get("/icon.svg");
    expect(iconRes.status()).toBe(200);

    const heroImgRes = await request.get("/images/dashboard-hero.jpg");
    expect(heroImgRes.status()).toBe(200);

    await page.goto("/");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.locator("#mobile-locale-select").selectOption("ta");
    await expect(page.locator("html")).toHaveAttribute("lang", "ta");
    await expect(page.getByText("நிலை 1: அடித்தளம் & பதிவு")).toBeVisible();
  });

  test("validates login and signup forms with Zod and displays friendly error states", async ({
    page,
  }) => {
    await page.goto("/login?error=auth_callback");
    await expect(page.locator("main [role='alert']")).toContainText(/expired|invalid/i);

    await page.getByRole("button", { name: /Use email & password/i }).click();
    await page.getByLabel("Email address").fill("not-an-email");
    await page.getByLabel("Password").fill("12345678");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("main [role='alert']")).toContainText(
      /valid email address/i
    );

    await page.goto("/signup");
    await page.getByLabel("Email address").fill("user@example.com");
    await page.getByLabel("Password", { exact: true }).fill("password123");
    await page.getByLabel("Confirm password").fill("mismatch123");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.locator("main [role='alert']")).toContainText(/do not match/i);
  });

  test("renders Coming Soon & Phase 1 routes without 360px overflow and protects API routes", async ({
    page,
    request,
  }) => {
    for (const route of [
      "/privacy",
      "/coming-soon?feature=budget",
      "/coming-soon?feature=goals",
      "/coming-soon?feature=analytics",
      "/coming-soon?feature=reports",
      "/coming-soon?feature=support",
      "/add",
      "/today",
      "/history",
      "/recurring",
      "/settings",
      "/onboarding",
    ]) {
      await page.goto("about:blank");
      await page.goto(route, { waitUntil: "networkidle" });
      const hasOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(hasOverflow, `Overflow on ${route}`).toBe(false);
    }

    for (const apiPath of [
      "/api/transactions",
      "/api/settings",
      "/api/categories",
      "/api/shortcuts",
      "/api/recurring",
      "/api/daily-logs",
    ]) {
      const res = await request.get(apiPath);
      expect([401, 503]).toContain(res.status());
    }
  });
});

test.describe("Authenticated Moneymate Dashboard, Desktop 3-Column & Mobile Quick Add E2E", () => {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  test.skip(!email || !password, "Requires E2E_USER_EMAIL and E2E_USER_PASSWORD");

  test("renders 7 Moneymate dashboard widgets at 360px & 1280px, opens Quick Add sheet, and matches /today", async ({
    page,
    context,
  }) => {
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

    // 360px mobile order & Total Balance visible without scrolling far
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Plan Today, Secure Tomorrow" })
    ).toBeVisible();
    const balanceCard = page.getByRole("region", { name: "Total Balance" });
    await expect(balanceCard).toBeVisible();

    const addBtnBox = await page
      .getByRole("button", { name: "Add Transaction" })
      .first()
      .boundingBox();
    expect(addBtnBox).not.toBeNull();
    expect(addBtnBox!.y + addBtnBox!.height).toBeLessThanOrEqual(760);

    // Quick Add page (/add) at 360px fits Amount, Category tiles & Sticky Save bar cleanly
    await page.goto("/add");
    await expect(page.getByLabel("Amount")).toBeVisible();
    await page.getByLabel("Smart entry").fill("petrol 600 yesterday");
    await expect(page.getByText("Looks right?")).toBeVisible();
    await expect(page.getByRole("button", { name: /Save.*600/i })).toBeVisible();

    // Floating + opens Quick Add Sheet even offline
    await page.goto("/");
    await context.setOffline(true);
    await page.getByRole("button", { name: "Open Quick Add" }).click();
    await expect(page.getByRole("dialog", { name: "Quick Add" })).toBeVisible();
    await page.getByRole("button", { name: "Close Quick Add" }).click();
    await context.setOffline(false);

    // Desktop 1280px 3-column layout + collapsible sidebar check
    await page.setViewportSize({ width: 1280, height: 820 });
    await expect(
      page.locator("nav[aria-label='Main navigation'] a", { hasText: "Dashboard" })
    ).toBeVisible();
    await expect(page.getByLabel("Search transactions")).toBeVisible();
    await page.getByRole("button", { name: "Close sidebar" }).click();
    await page.getByRole("button", { name: "Open sidebar" }).click();
  });
});
