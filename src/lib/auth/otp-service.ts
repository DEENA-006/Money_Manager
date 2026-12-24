import crypto from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { Resend } from "resend";
import { APP_CONFIG } from "@/config/app";

export const OTP_EXPIRY_MINUTES = 10;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;

export type OtpPurpose = "signup" | "email" | "recovery";

export type EmailProviderKind = "resend" | "smtp";

export interface OtpEmailContent {
  subject: string;
  html: string;
  text: string;
}

export interface EmailDeliveryResult {
  provider: EmailProviderKind;
  messageId?: string;
}

let ephemeralOtpSecret: string | null = null;

function getOtpHmacSecret(): string {
  const configured =
    process.env.OTP_HMAC_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.APP_LOCK_COOKIE_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim();

  if (configured && configured.length >= 16) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("OTP signing secret is not configured");
  }

  if (!ephemeralOtpSecret) {
    ephemeralOtpSecret = crypto.randomBytes(32).toString("hex");
  }
  return ephemeralOtpSecret;
}

/**
 * Generates a cryptographically secure 6-digit numeric verification code ("100000"-"999999").
 */
export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Computes a keyed SHA-256 HMAC digest binding the OTP to its normalized target email.
 */
export function hashOtpCode(email: string, otp: string): string {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedOtp = otp.trim();
  return crypto
    .createHmac("sha256", getOtpHmacSecret())
    .update(`${normalizedEmail}:${normalizedOtp}`)
    .digest("hex");
}

/**
 * Compares a submitted OTP against a stored SHA-256 HMAC digest in constant time.
 */
export function verifyOtpHash(
  email: string,
  submittedOtp: string,
  storedHash: string | null | undefined
): boolean {
  if (!storedHash || typeof storedHash !== "string") return false;
  const candidateHash = hashOtpCode(email, submittedOtp);
  try {
    const expected = Buffer.from(storedHash, "hex");
    const actual = Buffer.from(candidateHash, "hex");
    if (expected.length === 0 || expected.length !== actual.length) {
      return false;
    }
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function getActiveEmailProvider(): EmailProviderKind | null {
  const preferred = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS?.trim()
  );

  if (preferred === "smtp" && hasSmtp) return "smtp";
  if (preferred === "resend" && hasResend) return "resend";
  if (hasResend) return "resend";
  if (hasSmtp) return "smtp";
  return null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Builds a clean, high-contrast minimal HTML & plain-text email containing the 6-digit OTP.
 */
export function buildOtpEmailContent(params: {
  purpose: OtpPurpose;
  otp: string;
  expiryMinutes?: number;
}): OtpEmailContent {
  const appName = APP_CONFIG.name;
  const expiryMinutes = params.expiryMinutes ?? OTP_EXPIRY_MINUTES;

  const heading =
    params.purpose === "recovery"
      ? "Reset your password"
      : params.purpose === "email"
        ? `Sign in to ${appName}`
        : `Verify your ${appName} email`;

  const intro =
    params.purpose === "recovery"
      ? "Use this 6-digit code to confirm your identity and set a new password."
      : params.purpose === "email"
        ? "Enter this 6-digit verification code to sign in securely."
        : "Enter this 6-digit verification code to verify your email address and finish creating your account.";

  const subject = `${params.otp} is your ${appName} verification code`;
  const expiryText = `This code expires in ${expiryMinutes} minutes.`;
  const ignoreText =
    "If you didn't request this code, you can safely ignore this email.";

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:24px;background-color:#f3f6f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#17261d;">
  <div style="max-width:480px;margin:0 auto;background-color:#ffffff;border:1px solid #d5e8d6;border-radius:16px;padding:32px 28px;">
    <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#1f6b3a;">${escapeHtml(appName)}</p>
    <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;line-height:1.3;color:#112217;">${escapeHtml(heading)}</h1>
    <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#4b5c52;">${escapeHtml(intro)}</p>
    <div style="margin:0 0 24px;padding:18px 20px;background-color:#eef5ef;border:1px solid #c9decb;border-radius:12px;text-align:center;">
      <span style="display:inline-block;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:34px;font-weight:800;letter-spacing:8px;color:#112217;">${escapeHtml(params.otp)}</span>
    </div>
    <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#17261d;">${escapeHtml(expiryText)}</p>
    <p style="margin:0;font-size:12px;line-height:1.5;color:#5b6b60;">${escapeHtml(ignoreText)}</p>
  </div>
</body>
</html>`;

  const text = `${appName}\n\n${heading}\n${intro}\n\nVerification code: ${params.otp}\n\n${expiryText}\n${ignoreText}\n`;

  return { subject, html, text };
}

/**
 * Sends a 6-digit verification code to the user's real inbox via Resend (primary)
 * or Nodemailer SMTP (Gmail App Password fallback). Throws if delivery fails or provider is unconfigured.
 */
export async function sendOtpEmail(params: {
  to: string;
  purpose: OtpPurpose;
  otp: string;
}): Promise<EmailDeliveryResult> {
  const provider = getActiveEmailProvider();
  if (!provider) {
    throw new Error("EMAIL_PROVIDER_NOT_CONFIGURED");
  }

  const content = buildOtpEmailContent({
    purpose: params.purpose,
    otp: params.otp,
    expiryMinutes: OTP_EXPIRY_MINUTES,
  });

  if (provider === "resend") {
    const apiKey = process.env.RESEND_API_KEY!.trim();
    const from =
      process.env.EMAIL_FROM?.trim() ||
      process.env.RESEND_FROM_EMAIL?.trim() ||
      `${APP_CONFIG.name} <onboarding@resend.dev>`;

    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from,
      to: [params.to],
      subject: content.subject,
      html: content.html,
      text: content.text,
    });

    if (error) {
      throw new Error(`RESEND_DELIVERY_FAILED:${error.message}`);
    }

    return { provider: "resend", messageId: data?.id };
  }

  const host = process.env.SMTP_HOST!.trim();
  const parsedPort = Number.parseInt(process.env.SMTP_PORT?.trim() || "587", 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const user = process.env.SMTP_USER!.trim();
  const pass = process.env.SMTP_PASS!.trim();
  const from =
    process.env.EMAIL_FROM?.trim() ||
    process.env.RESEND_FROM_EMAIL?.trim() ||
    `${APP_CONFIG.name} <${user}>`;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  const info = await transporter.sendMail({
    from,
    to: params.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
  });

  return { provider: "smtp", messageId: info.messageId };
}

/**
 * Finds a Supabase Auth user by normalized lowercase email via profiles index
 * first, falling back cleanly to paginated Auth admin lookup.
 */
export async function findAuthUserByEmail(
  admin: SupabaseClient,
  emailLower: string
): Promise<User | null> {
  const { data: profile } = await admin
    .from("profiles")
    .select("user_id")
    .ilike("email", emailLower)
    .maybeSingle();

  if (profile?.user_id) {
    const { data: byId, error } = await admin.auth.admin.getUserById(
      String(profile.user_id)
    );
    if (!error && byId.user) {
      return byId.user;
    }
  }

  let page = 1;
  const perPage = 100;
  while (page <= 10) {
    const { data: listData, error: listErr } = await admin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (listErr || !listData?.users?.length) break;
    const match = listData.users.find(
      (u) => u.email?.trim().toLowerCase() === emailLower
    );
    if (match) return match;
    if (listData.users.length < perPage) break;
    page += 1;
  }

  return null;
}
