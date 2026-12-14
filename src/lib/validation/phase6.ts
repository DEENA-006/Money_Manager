import { z } from "@/lib/validation/zod";
import {
  isoDateSchema,
  needWantSchema,
  optionalNonNegativeMoneySchema,
  positiveMoneySchema,
  transactionSourceSchema,
  transactionTypeSchema,
  uuidSchema,
} from "@/lib/validation/phase1";
import { goalTypeSchema } from "@/lib/validation/phase4";

export const APP_LOCK_TIMEOUT_OPTIONS = [0, 60, 300, 900, 1800] as const;

export const pinStringSchema = z
  .string()
  .trim()
  .regex(/^\d{4,8}$/, "security.invalidPinFormat");

export const appLockTimeoutSchema = z.union([
  z.literal(0),
  z.literal(60),
  z.literal(300),
  z.literal(900),
  z.literal(1800),
]);

export const pinSetupSchema = z.object({
  pin: pinStringSchema,
  currentPin: z.string().trim().optional(),
  timeoutSeconds: appLockTimeoutSchema.optional(),
  resetViaReauth: z.boolean().optional().default(false),
});

export const pinConfigUpdateSchema = z.object({
  app_lock_enabled: z.boolean().optional(),
  app_lock_timeout_seconds: appLockTimeoutSchema.optional(),
  app_lock_biometric_enabled: z.boolean().optional(),
  currentPin: z.string().trim().optional(),
  disableResetViaReauth: z.boolean().optional().default(false),
});

export const pinVerifySchema = z.object({
  pin: pinStringSchema,
});

export const webauthnRegisterVerifySchema = z.object({
  credentialId: z.string().trim().min(8).max(512),
  publicKeySpkiBase64: z.string().trim().min(16).max(4096),
  clientDataJSON: z.string().trim().min(8),
  deviceLabel: z.string().trim().max(120).optional().default("Device passkey"),
});

export const webauthnAuthVerifySchema = z.object({
  credentialId: z.string().trim().min(8).max(512),
  authenticatorData: z.string().trim().min(8),
  clientDataJSON: z.string().trim().min(8),
  signature: z.string().trim().min(8),
});

export const backupCategorySchema = z.object({
  id: uuidSchema.optional(),
  system_key: z.string().trim().max(60).nullable().optional().default(null),
  name: z.string().trim().min(1).max(80),
  is_custom_name: z.boolean().optional().default(true),
  icon: z.string().trim().min(1).max(40).optional().default("tag"),
  type: z.enum(["income", "expense"]),
  is_hidden: z.boolean().optional().default(false),
  sort_order: z.number().int().optional().default(0),
});

export const backupTransactionSchema = z.object({
  id: uuidSchema.optional(),
  type: transactionTypeSchema,
  amount: positiveMoneySchema,
  currency: z.string().trim().min(3).max(6).optional().default("INR"),
  category_id: uuidSchema.nullable().optional().default(null),
  category_name: z.string().trim().max(80).nullable().optional().default(null),
  goal_id: uuidSchema.nullable().optional().default(null),
  item: z.string().trim().max(200).nullable().optional().default(null),
  note: z.string().trim().max(1000).nullable().optional().default(null),
  tx_date: isoDateSchema,
  tx_at: z.string().optional(),
  need_want: needWantSchema.nullable().optional().default(null),
  is_private: z.boolean().optional().default(false),
  source: transactionSourceSchema.optional().default("import"),
});

export const backupShortcutSchema = z.object({
  id: uuidSchema.optional(),
  name: z.string().trim().min(1).max(80),
  amount: positiveMoneySchema,
  category_id: uuidSchema.nullable().optional().default(null),
  type: z.enum(["income", "expense"]),
  need_want: needWantSchema.nullable().optional().default(null),
  is_private: z.boolean().optional().default(false),
});

export const backupBudgetSchema = z.object({
  id: uuidSchema.optional(),
  category_id: uuidSchema.nullable().optional().default(null),
  amount: positiveMoneySchema,
  period: z.literal("monthly").optional().default("monthly"),
  alert_80_enabled: z.boolean().optional().default(true),
  alert_100_enabled: z.boolean().optional().default(true),
  is_private: z.boolean().optional().default(false),
});

export const backupGoalSchema = z.object({
  id: uuidSchema.optional(),
  name: z.string().trim().min(1).max(120),
  goal_type: goalTypeSchema.optional().default("custom"),
  target_amount: positiveMoneySchema,
  current_amount: optionalNonNegativeMoneySchema.transform((v) => v ?? "0.00"),
  target_date: z.string().nullable().optional().default(null),
  leftover_split_pct: z.coerce.number().min(0).max(100).optional().default(0),
  is_private: z.boolean().optional().default(false),
});

export const backupPayloadSchema = z.object({
  version: z.literal(1).optional().default(1),
  exportedAt: z.string().optional(),
  currency: z.string().trim().min(3).max(6).optional().default("INR"),
  categories: z.array(backupCategorySchema).max(500).optional().default([]),
  transactions: z.array(backupTransactionSchema).max(10000).optional().default([]),
  shortcuts: z.array(backupShortcutSchema).max(200).optional().default([]),
  budgets: z.array(backupBudgetSchema).max(200).optional().default([]),
  goals: z.array(backupGoalSchema).max(200).optional().default([]),
});

export const backupRestoreCommitSchema = z.object({
  payload: backupPayloadSchema,
});

export const householdCreateSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(100),
  currency: z
    .string()
    .trim()
    .min(3)
    .max(6)
    .transform((v) => v.toUpperCase())
    .optional(),
});

export const householdInviteSchema = z.object({
  household_id: uuidSchema,
  email: z.string().trim().email("auth.errors.invalidEmail").max(200),
});

export const householdRespondInviteSchema = z.object({
  invitation_id: uuidSchema,
  decision: z.enum(["accepted", "declined"]),
});

export const deleteAllDataSchema = z.object({
  confirmation: z
    .string()
    .trim()
    .refine((v) => v === "DELETE", "security.deleteConfirmationMismatch"),
});
