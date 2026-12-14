import { z } from "@/lib/validation/zod";
import {
  isoDateSchema,
  optionalNonNegativeMoneySchema,
  positiveMoneySchema,
  uuidSchema,
} from "@/lib/validation/phase1";

const optionalText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const budgetUpsertSchema = z.object({
  category_id: uuidSchema.nullable().optional().default(null),
  amount: positiveMoneySchema,
  period: z.literal("monthly").optional().default("monthly"),
  alert_80_enabled: z.boolean().optional().default(true),
  alert_100_enabled: z.boolean().optional().default(true),
  is_private: z.boolean().optional().default(false),
  share_with_household: z.boolean().optional().default(false),
});

export const budgetPatchSchema = z.object({
  amount: positiveMoneySchema.optional(),
  alert_80_enabled: z.boolean().optional(),
  alert_100_enabled: z.boolean().optional(),
  is_private: z.boolean().optional(),
});

export const goalTypeSchema = z.enum([
  "savings",
  "investment",
  "emergency_fund",
  "training",
  "custom",
]);

export const goalCreateSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(120),
  goal_type: goalTypeSchema.optional().default("custom"),
  target_amount: positiveMoneySchema,
  current_amount: optionalNonNegativeMoneySchema.transform((v) => v ?? "0.00"),
  target_date: isoDateSchema.nullable().optional().default(null),
  leftover_split_pct: z.coerce.number().min(0).max(100).optional().default(0),
  is_private: z.boolean().optional().default(false),
  share_with_household: z.boolean().optional().default(false),
});

export const goalPatchSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(120).optional(),
  goal_type: goalTypeSchema.optional(),
  target_amount: positiveMoneySchema.optional(),
  current_amount: optionalNonNegativeMoneySchema,
  target_date: isoDateSchema.nullable().optional(),
  leftover_split_pct: z.coerce.number().min(0).max(100).optional(),
  is_archived: z.boolean().optional(),
  is_private: z.boolean().optional(),
});

export const goalContributionSchema = z.object({
  amount: positiveMoneySchema,
  tx_date: isoDateSchema.optional(),
  note: optionalText(300),
  client_tx_id: uuidSchema.optional(),
});

export const leftoverSplitApplySchema = z
  .object({
    total_amount: positiveMoneySchema,
    tx_date: isoDateSchema.optional(),
    allocations: z
      .array(
        z.object({
          goal_id: uuidSchema,
          percentage: z.coerce.number().min(0).max(100),
        })
      )
      .min(1)
      .max(50),
  })
  .refine(
    (data) =>
      data.allocations.reduce((sum, item) => sum + item.percentage, 0) <= 100.01,
    "validation.splitExceeds100"
  );

export const plannedExpenseCreateSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(120),
  amount: positiveMoneySchema,
  planned_date: isoDateSchema,
  category_hint: optionalText(60),
  notes: optionalText(500),
});

export const plannedExpensePatchSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(120).optional(),
  amount: positiveMoneySchema.optional(),
  planned_date: isoDateSchema.optional(),
  category_hint: optionalText(60),
  notes: optionalText(500),
  status: z.enum(["planned", "completed", "cancelled"]).optional(),
  create_transaction: z.boolean().optional().default(false),
  category_id: uuidSchema.nullable().optional(),
});

export const loanTypeSchema = z.enum([
  "gold",
  "bank",
  "personal",
  "credit_card",
  "other",
]);

export const dueRepeatRuleSchema = z.enum([
  "none",
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
]);

export const loanCreateSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(120),
  loan_type: loanTypeSchema.default("personal"),
  lender: z.string().trim().min(1, "validation.required").max(120),
  principal_amount: positiveMoneySchema,
  annual_interest_rate: z.coerce.number().min(0).max(200).default(0),
  emi_amount: optionalNonNegativeMoneySchema,
  paid_amount: optionalNonNegativeMoneySchema.transform((v) => v ?? "0.00"),
  due_date: isoDateSchema.nullable().optional().default(null),
  repeat_rule: dueRepeatRuleSchema.default("monthly"),
  notes: optionalText(500),
});

export const loanPatchSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(120).optional(),
  loan_type: loanTypeSchema.optional(),
  lender: z.string().trim().min(1, "validation.required").max(120).optional(),
  principal_amount: positiveMoneySchema.optional(),
  annual_interest_rate: z.coerce.number().min(0).max(200).optional(),
  rate_change_date: isoDateSchema.optional(),
  rate_change_note: optionalText(300),
  emi_amount: optionalNonNegativeMoneySchema,
  paid_amount: optionalNonNegativeMoneySchema,
  payment_amount: positiveMoneySchema.optional(),
  create_expense: z.boolean().optional().default(false),
  due_date: isoDateSchema.nullable().optional(),
  repeat_rule: dueRepeatRuleSchema.optional(),
  status: z.enum(["active", "closed"]).optional(),
  notes: optionalText(500),
});

export const billDueCreateSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(120),
  amount: positiveMoneySchema,
  category_id: uuidSchema.nullable().optional().default(null),
  due_date: isoDateSchema,
  repeat_rule: dueRepeatRuleSchema.default("none"),
  notes: optionalText(500),
});

export const billDuePatchSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(120).optional(),
  amount: positiveMoneySchema.optional(),
  category_id: uuidSchema.nullable().optional(),
  due_date: isoDateSchema.optional(),
  repeat_rule: dueRepeatRuleSchema.optional(),
  notes: optionalText(500),
  mark_paid: z.boolean().optional(),
  create_expense: z.boolean().optional().default(true),
  status: z.enum(["upcoming", "paid"]).optional(),
});
