import { expect, test } from "@playwright/test";

test.describe("Phase 2 PWA, Service Worker Offline Reload, Install Guide & APIs", () => {
  test("serves Service Worker & Install Guide in English/Tamil with zero 360px overflow and protects Phase 2 APIs", async ({
    page,
    request,
    context,
  }) => {
    // 1. Verify Service Worker script serves cleanly
    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    const swText = await swRes.text();
    expect(swText).toContain('addEventListener("push"');
    expect(swText).toContain('addEventListener("notificationclick"');

    // 2. Protected Phase 2 APIs reject unauthenticated requests
    const notificationsRes = await request.get("/api/notifications");
    expect(notificationsRes.status()).toBe(401);

    const pushListRes = await request.get("/api/push/subscriptions");
    expect(pushListRes.status()).toBe(401);

    const cronUnauthRes = await request.get("/api/cron/reminders");
    expect(cronUnauthRes.status()).toBe(401);

    // 3. Visit /install online -> verify zero horizontal overflow at 360px -> verify SW activates
    await page.goto("/install");
    await expect(
      page.getByRole("heading", { name: "Install Money Manager" })
    ).toBeVisible();
    await expect(page.getByTestId("install-android-card")).toBeVisible();
    await expect(page.getByTestId("install-ios-card")).toBeVisible();
    await expect(page.getByText(/iOS 16\.4\+/i)).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    // Wait for SW to finish registering & controlling the page
    const swActive = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });
    expect(swActive).toBe(true);

    // Visit /install once more so navigation cache captures /install cleanly, then test COLD OFFLINE RELOAD
    await page.goto("/install");
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Install Money Manager" })
    ).toBeVisible();
    await expect(page.getByTestId("install-ios-card")).toBeVisible();
    await context.setOffline(false);

    // Switch locale on / to Tamil and check /install Tamil heading
    await page.goto("/");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.locator("#mobile-locale-select").selectOption("ta");
    await page.goto("/install");
    await expect(
      page.getByRole("heading", { name: "Money Manager செயலியை நிறுவுக" })
    ).toBeVisible();
  });
});

test.describe("Phase 2 Authenticated Offline Cold Reload, Sync Queue Recovery & Settings", () => {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  test.skip(!email || !password, "Requires E2E_USER_EMAIL and E2E_USER_PASSWORD");

  test("opens /add offline after cold reload, logs entry to Dexie, and syncs online without duplicates", async ({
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

    // Check Settings renders Phase 2 schedule, quiet hours & Push card
    await page.goto("/settings");
    await expect(page.getByTestId("push-permission-card")).toBeVisible();
    await expect(page.getByTestId("weekly-summary-toggle")).toBeVisible();

    // Visit /add online so SW caches the authenticated route & assets
    await page.goto("/add");
    await expect(page.getByLabel("Amount")).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    // Go offline and perform a cold reload on /add
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Amount")).toBeVisible();

    // Create a unique offline transaction while offline (letters-only stamp avoids ambiguous two-number Smart Bar input)
    const alphaStamp = String(Date.now()).replace(
      /\d/g,
      (d) => "abcdefghij"[Number(d)]
    );
    const uniqueItem = `SW Offline Tea ${alphaStamp}`;
    await page.getByLabel("Smart entry").fill(`${uniqueItem} 45`);
    const saveButton = page.getByRole("button", { name: /Save.*45/i });
    await expect(saveButton).toBeEnabled();
    await saveButton.click();
    await expect(page.getByLabel("Amount")).toHaveValue("");

    // Come back online and visit /history to confirm Dexie queue syncs cleanly without duplicates
    await context.setOffline(false);
    await page.goto("/history");
    const syncBtn = page.getByRole("button", { name: /Sync now/i }).first();
    if (await syncBtn.isVisible().catch(() => false)) {
      await syncBtn.click().catch(() => {});
    }
    await expect(page.getByText(uniqueItem).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Pending \(/i)).toHaveCount(0, { timeout: 15000 });
    expect(await page.getByText(uniqueItem).count()).toBe(1);

    // Clean up E2E entry cleanly so repeated runs don't accumulate test rows
    await page.getByRole("button", { name: `Delete ${uniqueItem}` }).click();
    await expect(page.getByText(uniqueItem)).toHaveCount(0, { timeout: 10000 });
  });
});
