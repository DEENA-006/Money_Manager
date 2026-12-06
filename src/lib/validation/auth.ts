import { z } from "zod";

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

export const passwordSignInSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(8, "auth.errors.passwordTooShort")
    .max(128, "auth.errors.authFailed"),
});

export const passwordSignUpSchema = z
  .object({
    email: emailSchema,
    password: z
      .string()
      .min(8, "auth.errors.passwordTooShort")
      .max(128, "auth.errors.authFailed"),
    confirmPassword: z
      .string()
      .min(8, "auth.errors.passwordTooShort")
      .max(128, "auth.errors.authFailed"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "auth.errors.passwordMismatch",
    path: ["confirmPassword"],
  });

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
