// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

interface OtpDbRow {
  id: string;
  email: string;
  purpose: "signup" | "email" | "recovery";
  otp_hash: string;
  pending_name: string | null;
  attempts: number;
  expires_at: string;
  consumed_at: string | null;
  last_sent_at: string;
  created_at: string;
}

const routeState = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  verifyOtp: vi.fn(),
  adminCreateUser: vi.fn(),
  adminUpdateUserById: vi.fn(),
  adminGetUserById: vi.fn(),
  adminListUsers: vi.fn(),
  adminGenerateLink: vi.fn(),
  fromUpdateEq: vi.fn(async () => ({ data: null, error: null })),
  applyCookies: vi.fn((res: Response) => res),
  resendSend: vi.fn(),
  smtpSendMail: vi.fn(),
  otpRows: [] as OtpDbRow[],
  profileRows: [] as Array<{ user_id: string; email: string }>,
}));

vi.mock("resend", () => ({
  Resend: class MockResend {
    emails = {
      send: routeState.resendSend,
    };
  },
}));

vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn(() => ({
      sendMail: routeState.smtpSendMail,
    })),
  },
}));

vi.mock("@/lib/supabase/route-handler", () => ({
  createSupabaseRouteHandlerClient: vi.fn(async () => ({
    supabase: {
      auth: {
        signInWithPassword: routeState.signInWithPassword,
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

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => ({
    auth: {
      admin: {
        createUser: routeState.adminCreateUser,
        updateUserById: routeState.adminUpdateUserById,
        getUserById: routeState.adminGetUserById,
        listUsers: routeState.adminListUsers,
        generateLink: routeState.adminGenerateLink,
      },
    },
    from: (table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            ilike: (_col: string, val: string) => ({
              maybeSingle: async () => ({
                data:
                  routeState.profileRows.find(
                    (p) => p.email.toLowerCase() === val.toLowerCase()
                  ) ?? null,
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: routeState.fromUpdateEq,
          }),
        };
      }

      if (table === "email_otp_verifications") {
        return {
          select: () => {
            const filters: {
              email?: string;
              onlyUnconsumed?: boolean;
            } = {};
            const builder = {
              eq: (col: string, val: string) => {
                if (col === "email") filters.email = val;
                return builder;
              },
              is: (col: string, val: null) => {
                if (col === "consumed_at" && val === null) {
                  filters.onlyUnconsumed = true;
                }
                return builder;
              },
              order: () => builder,
              limit: () => builder,
              maybeSingle: async () => {
                const filtered = routeState.otpRows.filter((row) => {
                  if (filters.email && row.email !== filters.email) return false;
                  if (filters.onlyUnconsumed && row.consumed_at !== null) return false;
                  return true;
                });
                const latest = filtered[filtered.length - 1] ?? null;
                return { data: latest ? { ...latest } : null, error: null };
              },
            };
            return builder;
          },
          insert: (payload: Partial<OtpDbRow>) => ({
            select: () => ({
              single: async () => {
                const row: OtpDbRow = {
                  id: `otp-${routeState.otpRows.length + 1}`,
                  email: payload.email!,
                  purpose: payload.purpose ?? "email",
                  otp_hash: payload.otp_hash!,
                  pending_name: payload.pending_name ?? null,
                  attempts: payload.attempts ?? 0,
                  expires_at: payload.expires_at!,
                  consumed_at: null,
                  last_sent_at: payload.last_sent_at ?? new Date().toISOString(),
                  created_at: new Date().toISOString(),
                };
                routeState.otpRows.push(row);
                return { data: { id: row.id }, error: null };
              },
            }),
          }),
          update: (patch: Partial<OtpDbRow>) => {
            const filters: {
              id?: string;
              email?: string;
              attempts?: number;
              onlyUnconsumed?: boolean;
            } = {};
            let applied = false;
            let matchedRow: OtpDbRow | null = null;
            const applyPatch = () => {
              if (applied) return matchedRow;
              applied = true;
              for (const row of routeState.otpRows) {
                if (filters.id && row.id !== filters.id) continue;
                if (filters.email && row.email !== filters.email) continue;
                if (
                  typeof filters.attempts === "number" &&
                  row.attempts !== filters.attempts
                ) {
                  continue;
                }
                if (filters.onlyUnconsumed && row.consumed_at !== null) continue;
                Object.assign(row, patch);
                matchedRow = { ...row };
              }
              return matchedRow;
            };
            const chain = {
              eq: (col: string, val: string | number) => {
                if (col === "id") filters.id = String(val);
                if (col === "email") filters.email = String(val);
                if (col === "attempts") filters.attempts = Number(val);
                return chain;
              },
              is: (col: string, val: null) => {
                if (col === "consumed_at" && val === null) {
                  filters.onlyUnconsumed = true;
                }
                return chain;
              },
              select: () => ({
                maybeSingle: async () => {
                  const updated = applyPatch();
                  return { data: updated ? { id: updated.id } : null, error: null };
                },
              }),
              then: (resolve: (value: { data: null; error: null }) => void) => {
                applyPatch();
                resolve({ data: null, error: null });
              },
            };
            return chain;
          },
          delete: () => ({
            eq: async (_col: string, id: string) => {
              routeState.otpRows = routeState.otpRows.filter((r) => r.id !== id);
              return { error: null };
            },
          }),
        };
      }

      return {
        update: () => ({ eq: routeState.fromUpdateEq }),
      };
    },
  })),
}));

import {
  buildOtpEmailContent,
  generateSixDigitOtp,
  hashOtpCode,
  sendOtpEmail,
  verifyOtpHash,
} from "@/lib/auth/otp-service";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as sendOtpPost } from "@/app/api/auth/send-otp/route";
import { POST as verifyOtpPost } from "@/app/api/auth/verify-otp/route";

describe("Auth Validation, Real Email OTP Backend & Seamless AuthCard UI", () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
    process.env.OTP_HMAC_SECRET = "test-otp-hmac-signing-secret-12345";
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.RESEND_FROM_EMAIL;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.EMAIL_PROVIDER;

    resetUnauthRateLimitsForTests();
    vi.clearAllMocks();
    routeState.otpRows = [];
    routeState.profileRows = [];
    routeState.adminCreateUser.mockResolvedValue({
      data: {
        user: { id: "u-default", email: "user@example.com", email_confirmed_at: null },
      },
      error: null,
    });
    routeState.adminUpdateUserById.mockResolvedValue({
      data: {
        user: {
          id: "u-default",
          email: "user@example.com",
          email_confirmed_at: new Date().toISOString(),
        },
      },
      error: null,
    });
    window.localStorage.clear();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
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
    expect(sendOtpBodySchema.safeParse({ email: "direct@example.com" }).success).toBe(
      true
    );
    expect(
      verifyOtpBodySchema.safeParse({
        email: "tamil@example.com",
        otp: "123456",
        name: "Tamil User",
        password: "Password#1",
      }).success
    ).toBe(true);
    expect(
      verifyOtpBodySchema.safeParse({
        email: "tamil@example.com",
        otp: "12a456",
      }).success
    ).toBe(false);
  });

  it("generates CSPRNG 6-digit codes, hashes with SHA-256 HMAC, formats HTML email & delivers via Resend or Nodemailer SMTP", async () => {
    const code = generateSixDigitOtp();
    expect(code).toMatch(/^\d{6}$/);
    const digest = hashOtpCode("User@Example.com", code);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyOtpHash("user@example.com", code, digest)).toBe(true);
    expect(verifyOtpHash("other@example.com", code, digest)).toBe(false);
    expect(verifyOtpHash("user@example.com", "000000", digest)).toBe(false);

    const tpl = buildOtpEmailContent({ purpose: "signup", otp: "482913" });
    expect(tpl.subject).toContain("482913");
    expect(tpl.html).toContain("Money Manager");
    expect(tpl.html).toContain("482913");
    expect(tpl.html).toContain("monospace");
    expect(tpl.html).toContain("expires in 10 minutes");

    // Unconfigured throws cleanly
    await expect(
      sendOtpEmail({ to: "a@example.com", purpose: "signup", otp: "482913" })
    ).rejects.toThrow("EMAIL_PROVIDER_NOT_CONFIGURED");

    // Resend primary delivery
    process.env.RESEND_API_KEY = "re_test_key";
    process.env.EMAIL_FROM = "Money Manager <auth@example.com>";
    routeState.resendSend.mockResolvedValueOnce({
      data: { id: "msg-resend-1" },
      error: null,
    });
    const resResend = await sendOtpEmail({
      to: "a@example.com",
      purpose: "signup",
      otp: "482913",
    });
    expect(resResend).toEqual({ provider: "resend", messageId: "msg-resend-1" });
    expect(routeState.resendSend).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Money Manager <auth@example.com>",
        to: ["a@example.com"],
        html: expect.stringContaining("482913"),
      })
    );

    // Nodemailer Gmail SMTP delivery
    delete process.env.RESEND_API_KEY;
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_PORT = "465";
    process.env.SMTP_USER = "sender@gmail.com";
    process.env.SMTP_PASS = "abcd efgh ijkl mnop";
    routeState.smtpSendMail.mockResolvedValueOnce({ messageId: "msg-smtp-1" });
    const resSmtp = await sendOtpEmail({
      to: "b@example.com",
      purpose: "email",
      otp: "739204",
    });
    expect(resSmtp).toEqual({ provider: "smtp", messageId: "msg-smtp-1" });
    expect(routeState.smtpSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "b@example.com",
        html: expect.stringContaining("739204"),
      })
    );
  });

  it("enforces real OTP send/cooldown/expiry/5-attempt lockout/verify, hashes OTPs at rest, creates verified users & issues session cookies", async () => {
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

    // Fails loudly with 503 when neither RESEND_API_KEY nor SMTP is configured
    const unconfRes = await sendOtpPost(
      new Request("http://localhost/api/auth/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "signup",
          fullName: "Priya Nair",
          email: "priya@example.com",
          password: "Password1!",
        }),
      })
    );
    expect(unconfRes.status).toBe(503);

    // Configure Resend and capture sent plain 6-digit OTP from HTML email
    process.env.RESEND_API_KEY = "re_live_mock";
    let emailedOtp = "";
    routeState.resendSend.mockImplementation(
      async (payload: { html: string; to: string[] }) => {
        const match = payload.html.match(/>\s*(\d{6})\s*</);
        emailedOtp = match?.[1] ?? "";
        return { data: { id: "email-1" }, error: null };
      }
    );
    routeState.adminListUsers.mockResolvedValue({ data: { users: [] }, error: null });

    const sendRes = await sendOtpPost(
      new Request("http://localhost/api/auth/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "signup",
          fullName: "Priya Nair",
          email: "priya@example.com",
          password: "Password1!",
        }),
      })
    );
    expect(sendRes.status).toBe(200);
    const sendBody = (await sendRes.json()) as Record<string, unknown>;
    expect(sendBody.success).toBe(true);
    expect(sendBody.message).toBe("Verification code sent");
    expect(JSON.stringify(sendBody)).not.toContain(emailedOtp);
    expect(emailedOtp).toMatch(/^\d{6}$/);
    expect(routeState.otpRows).toHaveLength(1);
    expect(routeState.otpRows[0]!.otp_hash).not.toBe(emailedOtp);

    // 60-second cooldown rejects immediate repeat send with 429
    const spamRes = await sendOtpPost(
      new Request("http://localhost/api/auth/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "priya@example.com" }),
      })
    );
    expect(spamRes.status).toBe(429);

    // Wrong OTP increments attempts up to 5 and returns 400
    const wrongOtp = emailedOtp === "000000" ? "111111" : "000000";
    for (let attempt = 1; attempt <= 5; attempt++) {
      const badVerify = await verifyOtpPost(
        new Request("http://localhost/api/auth/verify-otp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: "priya@example.com",
            otp: wrongOtp,
            name: "Priya Nair",
            password: "Password1!",
          }),
        })
      );
      expect(badVerify.status).toBe(400);
      expect(routeState.otpRows[0]!.attempts).toBe(attempt);
    }

    // Subsequent try is locked out cleanly even if submitted with correct OTP
    const lockedVerify = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "priya@example.com",
          otp: emailedOtp,
          name: "Priya Nair",
          password: "Password1!",
        }),
      })
    );
    expect(lockedVerify.status).toBe(400);

    // Simulate cooldown expiry & expired OTP rejection
    routeState.otpRows = [
      {
        id: "otp-expired",
        email: "expired@example.com",
        purpose: "signup",
        otp_hash: hashOtpCode("expired@example.com", "222333"),
        pending_name: "Expired",
        attempts: 0,
        expires_at: new Date(Date.now() - 60_000).toISOString(),
        consumed_at: null,
        last_sent_at: new Date(Date.now() - 120_000).toISOString(),
        created_at: new Date(Date.now() - 120_000).toISOString(),
      },
    ];
    const expiredRes = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "expired@example.com",
          otp: "222333",
          password: "Password1!",
        }),
      })
    );
    expect(expiredRes.status).toBe(400);

    // Valid OTP confirms unconfirmed signup user created during send-otp, issues session cookie & consumes OTP atomically
    routeState.otpRows = [];
    routeState.adminCreateUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "u-fresh",
          email: "fresh@example.com",
          email_confirmed_at: null,
          user_metadata: { full_name: "Priya Nair" },
        },
      },
      error: null,
    });
    const sendOk = await sendOtpPost(
      new Request("http://localhost/api/auth/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "signup",
          fullName: "Priya Nair",
          email: "fresh@example.com",
          password: "Password1!",
        }),
      })
    );
    expect(sendOk.status).toBe(200);
    expect(routeState.adminCreateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "fresh@example.com",
        password: "Password1!",
        email_confirm: false,
      })
    );

    // Even if verify-otp omits password (e.g. resend or stale client state), confirming unconfirmed user still succeeds
    routeState.profileRows = [{ user_id: "u-fresh", email: "fresh@example.com" }];
    routeState.adminGetUserById.mockResolvedValueOnce({
      data: {
        user: {
          id: "u-fresh",
          email: "fresh@example.com",
          email_confirmed_at: null,
          user_metadata: { full_name: "Priya Nair" },
        },
      },
      error: null,
    });
    routeState.adminUpdateUserById.mockResolvedValueOnce({
      data: {
        user: {
          id: "u-fresh",
          email: "fresh@example.com",
          email_confirmed_at: new Date().toISOString(),
          user_metadata: { full_name: "Priya Nair" },
        },
      },
      error: null,
    });
    routeState.adminGenerateLink.mockResolvedValueOnce({
      data: { properties: { hashed_token: "hashed-magic-token" } },
      error: null,
    });
    routeState.verifyOtp.mockResolvedValueOnce({ data: {}, error: null });

    const verifyOk = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "fresh@example.com",
          otp: emailedOtp,
          name: "Priya Nair",
          redirectTo: "//evil.com",
        }),
      })
    );
    expect(verifyOk.status).toBe(200);
    const verifyBody = (await verifyOk.json()) as {
      success: boolean;
      redirectTo: string;
    };
    expect(verifyBody.success).toBe(true);
    expect(verifyBody.redirectTo).toBe("/");
    expect(routeState.adminUpdateUserById).toHaveBeenCalledWith(
      "u-fresh",
      expect.objectContaining({
        email_confirm: true,
      })
    );
    expect(routeState.otpRows[0]!.consumed_at).not.toBeNull();
    expect(verifyOk.headers.get("set-cookie")).toContain("mm_reauth_verified");
  });

  it("supports Log In, Sign Up live strength bar, OTP 6-digit paste/backspace/60s timer, shake toast, and success redirect", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const parsed = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === "/api/auth/send-otp" && parsed.mode === "signup") {
        return new Response(
          JSON.stringify({
            success: true,
            ok: true,
            verificationType: "signup",
            resendCooldownSeconds: 60,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/auth/verify-otp") {
        if (parsed.otp === "000000" || parsed.code === "000000") {
          return new Response(JSON.stringify({ error: "auth.errors.invalidCode" }), {
            status: 400,
          });
        }
        return new Response(
          JSON.stringify({ success: true, ok: true, redirectTo: "/" }),
          { status: 200 }
        );
      }
      if (url === "/api/auth/send-otp" && parsed.mode === "resend") {
        return new Response(
          JSON.stringify({
            success: true,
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
