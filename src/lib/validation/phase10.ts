import { z } from "@/lib/validation/zod";
import { emailSchema } from "@/lib/validation/auth";
import { uuidSchema } from "@/lib/validation/phase1";

export const profileUpdateSchema = z.object({
  display_name: z
    .string()
    .trim()
    .min(1, "account.invalidDisplayName")
    .max(80, "account.invalidDisplayName"),
});

export const emailChangeSchema = z.object({
  newEmail: emailSchema,
});

export const strongPasswordSchema = z
  .string()
  .min(8, "account.passwordTooWeak")
  .max(128, "account.passwordTooWeak")
  .refine(
    (pw) => /[A-Za-z]/.test(pw) && /\d/.test(pw),
    "account.passwordNeedsLetterAndDigit"
  );

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().max(128).optional().default(""),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1).max(128),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "auth.errors.passwordMismatch",
    path: ["confirmPassword"],
  });

export const reauthPasswordSchema = z.object({
  mode: z.literal("password"),
  password: z.string().min(1, "auth.errors.invalidCredentials").max(128),
});

export const reauthMagicLinkSchema = z.object({
  mode: z.literal("magiclink"),
});

export const reauthOtpSchema = z.object({
  mode: z.literal("otp"),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "auth.errors.invalidCode"),
});

export const reauthRequestSchema = z.discriminatedUnion("mode", [
  reauthPasswordSchema,
  reauthMagicLinkSchema,
  reauthOtpSchema,
]);

export const accountDeleteRequestSchema = z.object({
  confirmation: z
    .string()
    .trim()
    .refine((v) => v === "DELETE ACCOUNT", "account.deleteConfirmationMismatch"),
});

export const transferOwnershipSchema = z.object({
  household_id: uuidSchema,
  new_owner_user_id: uuidSchema,
});
