// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { AuthCard } from "@/components/auth/auth-card";
import {
  authLoginBodySchema,
  evaluatePasswordStrength,
  sendOtpBodySchema,
  verifyOtpBodySchema,
} from "@/lib/validation/auth";
import { resetUnauthRateLimitsForTests } from "@/lib/security/rate-limit";

const routerPushMock = vi.fn();
const routerRefreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: routerPushMock,
    refresh: routerRefreshMock,
  }),
  usePathname: () => "/login",
  useSearchParams: () => new URLSearchParams(),
}));

const routeState = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  signInWithOtp: vi.fn(),
  resend: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  verifyOtp: vi.fn(),
  fromUpdateEq: vi.fn(async () => ({ data: null, error: null })),
  applyCookies: vi.fn((res: Response) => res),
}));

vi.mock("@/lib/supabase/route-handler", () => ({
  createSupabaseRouteHandlerClient: vi.fn(async () => ({
    supabase: {
      auth: {
        signInWithPassword: routeState.signInWithPassword,
        signUp: routeState.signUp,
        signOut: routeState.signOut,
        signInWithOtp: routeState.signInWithOtp,
        resend: routeState.resend,
        resetPasswordForEmail: routeState.resetPasswordForEmail,
        verifyOtp: routeState.verifyOtp,
      },
      from: () => ({
        update: () => ({
          eq: routeState.fromUpdateEq,
        }),
      }),
    },
    applyCookies: routeState.applyCookies,
  })),
}));

import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as sendOtpPost } from "@/app/api/auth/send-otp/route";
import { POST as verifyOtpPost } from "@/app/api/auth/verify-otp/route";

describe("Auth Validation, API Route Handlers & Seamless AuthCard UI", () => {
  beforeEach(() => {
    resetUnauthRateLimitsForTests();
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("evaluates password strength levels and validates auth payloads strictly with Zod", () => {
    expect(evaluatePasswordStrength("").level).toBe("empty");
    expect(evaluatePasswordStrength("abc").level).toBe("weak");
    expect(evaluatePasswordStrength("abcdefgh").level).toBe("weak");
    expect(evaluatePasswordStrength("Abcdefgh").level).toBe("fair");
    expect(evaluatePasswordStrength("Abcdefg1").level).toBe("good");
    expect(evaluatePasswordStrength("StrongPass#2026").level).toBe("strong");

    expect(
      authLoginBodySchema.safeParse({
        email: "user@example.com",
        password: "password123",
      }).success
    ).toBe(true);
    expect(
      sendOtpBodySchema.safeParse({
        mode: "signup",
        fullName: "தமிழ் பயனர்",
        email: "tamil@example.com",
        password: "Password#1",
      }).success
    ).toBe(true);
    expect(
      verifyOtpBodySchema.safeParse({
        email: "tamil@example.com",
        code: "123456",
        verificationType: "signup",
      }).success
    ).toBe(true);
    expect(
      verifyOtpBodySchema.safeParse({
        email: "tamil@example.com",
        code: "12a456",
        verificationType: "signup",
      }).success
    ).toBe(false);
  });

  it("handles real /api/auth/login, /api/auth/send-otp, and /api/auth/verify-otp flows securely", async () => {
    routeState.signInWithPassword.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Invalid login credentials", status: 400 },
    });
    const badLogin = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "a@example.com", password: "wrongpass" }),
      })
    );
    expect(badLogin.status).toBe(401);

    routeState.signInWithPassword.mockResolvedValueOnce({
      data: { user: { id: "u-1", email: "a@example.com" } },
      error: null,
    });
    const goodLogin = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "a@example.com",
          password: "Password1!",
          redirectTo: "https://evil.example",
        }),
      })
    );
    expect(goodLogin.status).toBe(200);
    const loginBody = (await goodLogin.json()) as {
      ok: boolean;
      redirectTo: string;
    };
    expect(loginBody.ok).toBe(true);
    expect(loginBody.redirectTo).toBe("/");
    expect(goodLogin.headers.get("set-cookie")).toContain("mm_reauth_verified");

    // Duplicate email detection via empty identities array
    routeState.signUp.mockResolvedValueOnce({
      data: { user: { id: "u-dup", identities: [] }, session: null },
      error: null,
    });
    const dupRes = await sendOtpPost(
      new Request("http://localhost/api/auth/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "signup",
          fullName: "Existing User",
          email: "dup@example.com",
          password: "Password1!",
        }),
      })
    );
    expect(dupRes.status).toBe(409);

    // Signup with Confirm Email OFF falls back to real email OTP dispatch
    routeState.signUp.mockResolvedValueOnce({
      data: {
        user: { id: "u-2", email: "new@example.com", identities: [{ id: "id-1" }] },
        session: { access_token: "temp" },
      },
      error: null,
    });
    routeState.signOut.mockResolvedValueOnce({ error: null });
    routeState.signInWithOtp.mockResolvedValueOnce({ error: null });
    const sendRes = await sendOtpPost(
      new Request("http://localhost/api/auth/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "signup",
          fullName: "Priya Nair",
          email: "new@example.com",
          password: "Password1!",
        }),
      })
    );
    expect(sendRes.status).toBe(200);
    const sendBody = (await sendRes.json()) as {
      verificationType: string;
      resendCooldownSeconds: number;
    };
    expect(sendBody.verificationType).toBe("email");
    expect(sendBody.resendCooldownSeconds).toBe(60);

    // Verify OTP updates display_name and rejects open redirects
    routeState.verifyOtp.mockResolvedValueOnce({
      data: {
        user: {
          id: "u-2",
          email: "new@example.com",
          user_metadata: { full_name: "Priya Nair" },
        },
      },
      error: null,
    });
    const verifyRes = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "new@example.com",
          code: "482913",
          verificationType: "email",
          fullName: "Priya Nair",
          redirectTo: "//evil.com",
        }),
      })
    );
    expect(verifyRes.status).toBe(200);
    const verifyBody = (await verifyRes.json()) as {
      ok: boolean;
      redirectTo: string;
    };
    expect(verifyBody.redirectTo).toBe("/");
    expect(routeState.fromUpdateEq).toHaveBeenCalled();
  });

  it("supports Log In, Sign Up live strength bar, OTP 6-digit paste/backspace/60s timer, shake toast, and success redirect", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const parsed = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === "/api/auth/send-otp" && parsed.mode === "signup") {
        return new Response(
          JSON.stringify({
            ok: true,
            verificationType: "signup",
            resendCooldownSeconds: 60,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/auth/verify-otp") {
        if (parsed.code === "000000") {
          return new Response(JSON.stringify({ error: "auth.errors.invalidCode" }), {
            status: 401,
          });
        }
        return new Response(JSON.stringify({ ok: true, redirectTo: "/" }), {
          status: 200,
        });
      }
      if (url === "/api/auth/send-otp" && parsed.mode === "resend") {
        return new Response(
          JSON.stringify({
            ok: true,
            verificationType: "signup",
            resendCooldownSeconds: 60,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: "unknown" }), { status: 400 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <I18nProvider initialLocale="en">
        <AuthCard initialMode="login" />
      </I18nProvider>
    );

    // Log In eye toggle and Forgot Password link exist
    const loginPwInput = screen.getByLabelText(/^Password$/i);
    expect(loginPwInput).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: /Toggle visibility/i }));
    expect(loginPwInput).toHaveAttribute("type", "text");
    expect(
      screen.getByRole("link", { name: /Forgot password\?/i })
    ).toBeInTheDocument();

    // Switch pill tab to Sign Up
    fireEvent.click(screen.getByRole("tab", { name: "Sign Up" }));
    expect(screen.getByLabelText(/Full name/i)).toBeInTheDocument();

    // Live password strength bar updates live
    const signupPw = screen.getByLabelText(/^Password$/i);
    fireEvent.change(signupPw, { target: { value: "weakpw" } });
    expect(screen.getByTestId("password-strength-label")).toHaveTextContent("Weak");
    fireEvent.change(signupPw, { target: { value: "StrongPass#2026" } });
    expect(screen.getByTestId("password-strength-label")).toHaveTextContent("Strong");

    // Submit Sign Up -> Send Verification Code
    fireEvent.change(screen.getByLabelText(/Full name/i), {
      target: { value: "Aarav Kumar" },
    });
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "aarav@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send Verification Code/i }));

    await waitFor(() => {
      expect(screen.getByText("aarav@example.com")).toBeInTheDocument();
    });
    expect(screen.getByTestId("auth-pill-toast")).toHaveTextContent(
      /Verification code sent/i
    );

    // Verify 60s countdown starts active and disabled
    const resendBtn = screen.getByTestId("resend-otp-btn");
    expect(resendBtn).toBeDisabled();
    expect(resendBtn).toHaveTextContent(/60s/);

    // Paste wrong 6-digit code -> auto-submits -> triggers shake & error toast
    const box1 = screen.getByLabelText("Digit 1 of 6");
    fireEvent.paste(box1, {
      clipboardData: { getData: () => "000000" },
    });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/didn't work/i);
    });
    expect(screen.getByTestId("auth-pill-toast")).toHaveTextContent(/didn't work/i);

    // Backspace from box 6 clears digit cleanly and moves to box 5
    const box6 = screen.getByLabelText("Digit 6 of 6") as HTMLInputElement;
    expect(box6.value).toBe("0");
    fireEvent.keyDown(box6, { key: "Backspace" });
    expect(box6.value).toBe("");

    // Paste valid 6-digit code -> checkmark success -> routes to dashboard
    fireEvent.paste(box1, {
      clipboardData: { getData: () => "654321" },
    });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /You're in/i })).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith("/");
    });

    vi.unstubAllGlobals();
  });

  it("renders translated auth labels across English, Tamil, and Hindi without raw keys", () => {
    for (const locale of ["en", "ta", "hi"] as const) {
      const { container, unmount } = render(
        <I18nProvider initialLocale={locale}>
          <AuthCard initialMode="signup" />
        </I18nProvider>
      );
      expect(container.textContent).not.toMatch(/\bauth\.[a-zA-Z0-9_.]+\b/);
      unmount();
    }
  });
});
