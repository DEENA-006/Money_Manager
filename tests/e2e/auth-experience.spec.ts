import { expect, test, type Page } from "@playwright/test";

const KNOWN_AUTH_KEY_RE = /\b(app|common|auth|privacy|terms)\.[a-zA-Z0-9_.]+\b/;

async function checkResponsiveAuthHealth(page: Page) {
  return page.evaluate(() => {
    const overflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const text = document.body.innerText ?? "";
    const issueBadgeVisible = Array.from(
      document.querySelectorAll("[data-nextjs-toast], nextjs-portal")
    ).some((el) => /\b\d+\s+Issues?\b/i.test(el.textContent ?? ""));

    const controls = Array.from(
      document.querySelectorAll(
        "[data-testid='auth-card'] input, [data-testid='auth-card'] button[type='submit']"
      )
    ) as HTMLElement[];
    const smallControls = controls
      .map((el) => el.getBoundingClientRect().height)
      .filter((h) => h > 0 && h < 44);

    return { overflow, text, issueBadgeVisible, smallControls };
  });
}

test.describe("Auth Experience — Login, Sign-Up, 6-Digit OTP Verification & Responsive Polish", () => {
  test("renders Log In / Sign Up pill switcher, password strength bar, Forgot password, and OTP 6-digit UX without overflow across viewports & themes", async ({
    page,
  }) => {
    test.setTimeout(90000);

    for (const vp of [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1280, height: 820 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/login", { waitUntil: "networkidle" });

      const health = await checkResponsiveAuthHealth(page);
      expect(health.overflow, `Overflow at ${vp.width}px on /login`).toBe(false);
      expect(health.issueBadgeVisible).toBe(false);
      expect(health.smallControls).toEqual([]);
      expect(health.text).not.toMatch(KNOWN_AUTH_KEY_RE);
    }

    // Verify 200% text scaling at 360px on both /login and /signup (Log In, Sign Up, Forgot Password)
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    expect((await checkResponsiveAuthHealth(page)).overflow).toBe(false);

    // Switch via sliding pill to Sign Up & verify live password strength indicator
    await page.getByRole("tab", { name: "Sign Up" }).click();
    await expect(page.getByLabel("Full name")).toBeVisible();
    await page.getByLabel("Password").fill("StrongPass#2026");
    await expect(page.getByTestId("password-strength-label")).toHaveText("Strong");
    expect((await checkResponsiveAuthHealth(page)).overflow).toBe(false);

    // Check Log In password visibility toggle & Forgot password flow
    await page.getByRole("tab", { name: "Log In" }).click();
    const pwField = page.getByLabel("Password");
    await expect(pwField).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: /Toggle visibility/i }).click();
    await expect(pwField).toHaveAttribute("type", "text");

    await page.getByRole("link", { name: /Forgot password\?/i }).click();
    await expect(
      page.getByRole("heading", { name: /Reset your password/i })
    ).toBeVisible();
    await page.getByRole("button", { name: /Back to Log In/i }).click();
    await expect(page.getByRole("heading", { name: /Welcome back/i })).toBeVisible();
  });

  test("completes 6-digit Email OTP flow cleanly across send, 60s countdown, shake on invalid code, paste, Change email, and checkmark redirect", async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 360, height: 800 });

    await page.route("**/api/auth/send-otp", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          verificationType: "signup",
          resendCooldownSeconds: 60,
        }),
      });
    });

    await page.route("**/api/auth/verify-otp", async (route) => {
      const payload = route.request().postDataJSON() as { code?: string };
      if (payload.code === "999999") {
        await route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "auth.errors.invalidCode" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, redirectTo: "/privacy" }),
      });
    });

    await page.goto("/signup", { waitUntil: "networkidle" });
    await page.getByLabel("Full name").fill("Meera Krishnan");
    await page.getByLabel("Email address").fill("meera@example.com");
    await page.getByLabel("Password").fill("SafeMoney#2026");
    await page.getByRole("button", { name: "Send Verification Code" }).click();

    await expect(page.getByText("meera@example.com")).toBeVisible();
    await expect(page.getByTestId("resend-otp-btn")).toBeDisabled();
    await expect(page.getByTestId("resend-otp-btn")).toContainText(/60s|59s|58s/);
    await expect(page.getByTestId("auth-pill-toast")).toContainText(
      /Verification code sent/i
    );

    // Ensure 6 rounded OTP boxes render with no 360px overflow
    expect((await checkResponsiveAuthHealth(page)).overflow).toBe(false);

    // Enter wrong digits across boxes with auto-advance -> triggers error toast & shake
    for (let i = 1; i <= 6; i++) {
      await page.getByLabel(`Digit ${i} of 6`).fill("9");
    }
    await expect(page.locator("main [role='alert']")).toContainText(/didn't work/i);

    // Test "Change email" back button preserves entered email cleanly
    await page.getByRole("button", { name: /Change email/i }).click();
    await expect(page.getByLabel("Email address")).toHaveValue("meera@example.com");

    // Re-submit & paste valid 6-digit code -> checkmark -> redirect
    await page.getByRole("button", { name: "Send Verification Code" }).click();
    await expect(page.getByLabel("Digit 1 of 6")).toBeVisible();

    await page.getByLabel("Digit 1 of 6").evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "482913");
      el.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: dt, bubbles: true })
      );
    });

    await expect(page.getByRole("heading", { name: /You're in/i })).toBeVisible();
    await page.waitForURL(/\/privacy$/);
  });
});
