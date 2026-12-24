import { z } from "@/lib/validation/zod";

export function sanitizeRelativeRedirectPath(
  nextParam?: string | null,
  fallback = "/"
): string {
  if (!nextParam || typeof nextParam !== "string") return fallback;
  const trimmed = nextParam.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, "http://localhost.local");
    if (parsed.origin !== "http://localhost.local") {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export const emailSchema = z
  .string()
  .trim()
  .min(1, "auth.errors.invalidEmail")
  .email("auth.errors.invalidEmail")
  .max(254, "auth.errors.invalidEmail");

export const magicLinkFormSchema = z.object({
  email: emailSchema,
});

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "auth.errors.invalidCode");

export const fullNameSchema = z
  .string()
  .trim()
  .min(1, "auth.errors.nameRequired")
  .max(100, "auth.errors.nameTooLong");

export const passwordValueSchema = z
  .string()
  .min(8, "auth.errors.passwordTooShort")
  .max(128, "auth.errors.authFailed");

export const passwordSignInSchema = z.object({
  email: emailSchema,
  password: passwordValueSchema,
});

export const passwordSignUpSchema = z
  .object({
    email: emailSchema,
    password: passwordValueSchema,
    confirmPassword: passwordValueSchema,
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "auth.errors.passwordMismatch",
    path: ["confirmPassword"],
  });

export const signUpSendOtpSchema = z.object({
  mode: z.literal("signup"),
  fullName: fullNameSchema,
  email: emailSchema,
  password: passwordValueSchema,
});

export const resendOtpSchema = z.object({
  mode: z.literal("resend"),
  email: emailSchema,
  verificationType: z.enum(["signup", "email", "recovery"]),
  redirectTo: z.string().max(256).optional(),
});

export const magicOtpSchema = z.object({
  mode: z.literal("magic"),
  email: emailSchema,
  redirectTo: z.string().max(256).optional(),
});

export const recoveryRequestSchema = z.object({
  mode: z.literal("recovery"),
  email: emailSchema,
});

export const directEmailOtpSchema = z.object({
  mode: z.undefined().optional(),
  email: emailSchema,
  name: z.string().trim().max(100).optional(),
  fullName: z.string().trim().max(100).optional(),
  password: passwordValueSchema.optional(),
  verificationType: z.enum(["signup", "email", "recovery"]).optional(),
  redirectTo: z.string().max(256).optional(),
});

export const sendOtpBodySchema = z.union([
  z.discriminatedUnion("mode", [
    signUpSendOtpSchema,
    resendOtpSchema,
    magicOtpSchema,
    recoveryRequestSchema,
  ]),
  directEmailOtpSchema,
]);

export const verifyOtpBodySchema = z
  .object({
    email: emailSchema,
    otp: otpCodeSchema.optional(),
    code: otpCodeSchema.optional(),
    name: z.string().trim().max(100).optional(),
    fullName: z.string().trim().max(100).optional(),
    password: z.preprocess(
      (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
      passwordValueSchema.optional()
    ),
    verificationType: z.enum(["signup", "email", "recovery"]).default("signup"),
    redirectTo: z.string().max(256).optional(),
  })
  .refine((data) => Boolean(data.otp ?? data.code), {
    message: "auth.errors.invalidCode",
    path: ["otp"],
  });

export const authLoginBodySchema = z.object({
  email: emailSchema,
  password: passwordValueSchema,
  redirectTo: z.string().max(256).optional(),
});

export const resetPasswordBodySchema = z.object({
  password: passwordValueSchema,
});

export type PasswordStrengthLevel = "empty" | "weak" | "fair" | "good" | "strong";

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  level: PasswordStrengthLevel;
  checks: {
    minLength: boolean;
    mixedCase: boolean;
    hasNumber: boolean;
    hasSymbolOrLong: boolean;
  };
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return {
      score: 0,
      level: "empty",
      checks: {
        minLength: false,
        mixedCase: false,
        hasNumber: false,
        hasSymbolOrLong: false,
      },
    };
  }

  const minLength = password.length >= 8;
  const mixedCase = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbolOrLong = /[^A-Za-z0-9\s]/.test(password) || password.length >= 12;

  let raw = 0;
  if (minLength) raw += 1;
  if (mixedCase) raw += 1;
  if (hasNumber) raw += 1;
  if (hasSymbolOrLong) raw += 1;
  if (!minLength && raw > 1) raw = 1;

  const score = Math.min(4, Math.max(1, raw)) as 1 | 2 | 3 | 4;
  const level: PasswordStrengthLevel =
    score === 1 ? "weak" : score === 2 ? "fair" : score === 3 ? "good" : "strong";

  return {
    score,
    level,
    checks: { minLength, mixedCase, hasNumber, hasSymbolOrLong },
  };
}

export const authCallbackQuerySchema = z.object({
  code: z.string().min(1).max(512).optional(),
  token_hash: z.string().min(1).max(512).optional(),
  type: z
    .enum(["signup", "invite", "magiclink", "recovery", "email_change", "email"])
    .optional(),
  next: z.string().max(256).optional(),
});

/**
 * Maps internal Supabase Auth errors to friendly, non-technical i18n keys.
 */
export function mapAuthErrorToKey(
  errorCodeOrMessage?: string | null,
  fallbackKey = "auth.errors.authFailed"
): string {
  if (!errorCodeOrMessage) return fallbackKey;
  const normalized = errorCodeOrMessage.toLowerCase();

  if (normalized.includes("rate") || normalized.includes("too many")) {
    return "auth.errors.rateLimited";
  }
  if (
    normalized.includes("invalid login") ||
    normalized.includes("invalid credentials")
  ) {
    return "auth.errors.invalidCredentials";
  }
  if (normalized.includes("email not confirmed")) {
    return "auth.errors.emailNotConfirmed";
  }
  if (
    normalized.includes("already registered") ||
    normalized.includes("already exists")
  ) {
    return "auth.errors.accountExists";
  }
  if (normalized.includes("otp") || normalized.includes("token")) {
    return "auth.errors.invalidCode";
  }
  return fallbackKey;
}
