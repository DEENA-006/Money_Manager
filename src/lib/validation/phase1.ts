import { z } from "@/lib/validation/zod";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import { isValidTimezone } from "@/lib/datetime/timezone";

export const uuidSchema = z.string().uuid();

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "validation.invalidDate")
  .refine((val) => {
    const [y, m, d] = val.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
    );
  }, "validation.invalidDate");

export const positiveMoneySchema = z
  .string()
  .trim()
  .regex(/^\d{1,12}(?:\.\d{1,2})?$/, "validation.invalidAmount")
  .refine((val) => {
    try {
      return parseDecimalMoneyToMinor(val, "INR") > BigInt(0);
    } catch {
      return false;
    }
  }, "validation.amountMustBePositive");

export const optionalNonNegativeMoneySchema = z
  .union([
    z.literal(""),
    z.null(),
    z
      .string()
      .trim()
      .regex(/^\d{1,12}(?:\.\d{1,2})?$/, "validation.invalidAmount"),
  ])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null || val === "") return null;
    return val;
  });

export const transactionTypeSchema = z.enum(["income", "expense", "goal_transfer"]);
export const needWantSchema = z.enum(["need", "want"]);
export const transactionSourceSchema = z.enum([
  "manual",
  "voice",
  "import",
  "recurring",
]);

const optionalTrimmedText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null));

export const transactionCreateSchema = z.object({
  id: uuidSchema.optional(),
  client_tx_id: uuidSchema.optional(),
  household_id: uuidSchema.nullable().optional(),
  category_id: uuidSchema.nullable().optional(),
  goal_id: uuidSchema.nullable().optional(),
  type: transactionTypeSchema,
  amount: positiveMoneySchema,
  currency: z
    .string()
    .trim()
    .min(3)
    .max(6)
    .transform((v) => v.toUpperCase())
    .optional(),
  item: optionalTrimmedText(200),
  note: optionalTrimmedText(1000),
  tx_date: isoDateSchema,
  tx_at: z.string().datetime().optional(),
  need_want: needWantSchema.nullable().optional(),
  is_private: z.boolean().optional().default(false),
  source: transactionSourceSchema.optional().default("manual"),
  import_batch_id: uuidSchema.nullable().optional(),
  confirm_duplicate: z.boolean().optional().default(false),
  updated_at: z.string().datetime().optional(),
});

export const transactionPatchSchema = z.object({
  category_id: uuidSchema.nullable().optional(),
  goal_id: uuidSchema.nullable().optional(),
  type: transactionTypeSchema.optional(),
  amount: positiveMoneySchema.optional(),
  item: optionalTrimmedText(200),
  note: optionalTrimmedText(1000),
  tx_date: isoDateSchema.optional(),
  tx_at: z.string().datetime().optional(),
  need_want: needWantSchema.nullable().optional(),
  is_private: z.boolean().optional(),
  deleted_at: z.string().datetime().nullable().optional(),
  updated_at: z.string().datetime().optional(),
});

export const shortcutCreateSchema = z.object({
  id: uuidSchema.optional(),
  name: z.string().trim().min(1, "validation.required").max(80),
  amount: positiveMoneySchema,
  category_id: uuidSchema.nullable().optional(),
  type: transactionTypeSchema,
  need_want: needWantSchema.nullable().optional(),
  is_private: z.boolean().optional().default(false),
  household_id: uuidSchema.nullable().optional(),
});

export const recurringFrequencySchema = z.enum([
  "daily",
  "weekly",
  "monthly",
  "yearly",
]);

export const recurringRuleBaseSchema = z.object({
  type: transactionTypeSchema,
  amount: positiveMoneySchema,
  category_id: uuidSchema.nullable().optional(),
  item: optionalTrimmedText(200),
  note: optionalTrimmedText(1000),
  need_want: needWantSchema.nullable().optional(),
  is_private: z.boolean().optional().default(false),
  household_id: uuidSchema.nullable().optional(),
  frequency: recurringFrequencySchema,
  day_of_month: z.number().int().min(1).max(31).nullable().optional(),
  start_date: isoDateSchema,
  end_date: isoDateSchema.nullable().optional(),
  is_paused: z.boolean().optional().default(false),
});

export const recurringRuleCreateSchema = recurringRuleBaseSchema.refine(
  (data) => !data.end_date || data.end_date >= data.start_date,
  {
    message: "validation.endDateBeforeStart",
    path: ["end_date"],
  }
);

export const recurringRulePatchSchema = recurringRuleBaseSchema
  .partial()
  .refine(
    (data) => !data.end_date || !data.start_date || data.end_date >= data.start_date,
    {
      message: "validation.endDateBeforeStart",
      path: ["end_date"],
    }
  );

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(80),
  icon: z.string().trim().min(1).max(40).default("tag"),
  type: transactionTypeSchema,
  household_id: uuidSchema.nullable().optional(),
});

export const categoryPatchSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(80).optional(),
  icon: z.string().trim().min(1).max(40).optional(),
  is_hidden: z.boolean().optional(),
  sort_order: z.number().int().min(0).max(10000).optional(),
});

export const categoryDeleteSchema = z.object({
  replacement_category_id: uuidSchema.nullable().optional(),
});

export const settingsPatchSchema = z.object({
  language: z.enum(["en", "ta", "hi"]).optional(),
  currency: z
    .string()
    .trim()
    .min(3)
    .max(6)
    .transform((v) => v.toUpperCase())
    .optional(),
  number_format: z.enum(["auto", "indian", "standard"]).optional(),
  timezone: z
    .string()
    .trim()
    .refine(isValidTimezone, "validation.invalidTimezone")
    .optional(),
  reminder_time: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, "validation.invalidTime")
    .optional(),
  reminder_enabled: z.boolean().optional(),
  weekly_summary_enabled: z.boolean().optional(),
  weekly_summary_day: z
    .enum([
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ])
    .optional(),
  weekly_summary_time: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, "validation.invalidTime")
    .optional(),
  quiet_hours_start: z
    .union([
      z.literal(""),
      z.null(),
      z
        .string()
        .trim()
        .regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, "validation.invalidTime"),
    ])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      return v === null || v === "" ? null : v;
    }),
  quiet_hours_end: z
    .union([
      z.literal(""),
      z.null(),
      z
        .string()
        .trim()
        .regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, "validation.invalidTime"),
    ])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      return v === null || v === "" ? null : v;
    }),
  telegram_enabled: z.boolean().optional(),
  budget_alerts_enabled: z.boolean().optional(),
  due_reminders_enabled: z.boolean().optional(),
  due_reminder_days_before: z.array(z.number().int().min(0).max(30)).max(6).optional(),
  unusual_alerts_enabled: z.boolean().optional(),
  unusual_alert_sensitivity: z.enum(["low", "medium", "high"]).optional(),
  unusual_alerts_push_enabled: z.boolean().optional(),
  weekly_backup_enabled: z.boolean().optional(),
  report_default_tab: z.enum(["day", "week", "month"]).optional(),
  report_default_range: z
    .enum(["this_month", "last_month", "last_7_days", "last_30_days", "last_6_months"])
    .optional(),
  report_visible_charts: z
    .array(
      z.enum([
        "overview",
        "category_breakdown",
        "needs_wants",
        "trend_6m",
        "budget_pace",
        "weekday_pattern",
        "top_expenses",
        "pivot_table",
      ])
    )
    .max(8)
    .optional(),
  monthly_report_email_enabled: z.boolean().optional(),
  week_start_day: z.enum(["sunday", "monday", "saturday"]).optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  palette: z.enum(["green", "gold"]).optional(),
  text_size: z.enum(["normal", "large", "xl"]).optional(),
  monthly_income: optionalNonNegativeMoneySchema,
  monthly_savings_goal: optionalNonNegativeMoneySchema,
  onboarding_completed: z.boolean().optional(),
});

export const onboardingSchema = z.object({
  language: z.enum(["en", "ta", "hi"]),
  currency: z
    .string()
    .trim()
    .min(3)
    .max(6)
    .transform((v) => v.toUpperCase()),
  number_format: z.enum(["auto", "indian", "standard"]).default("auto"),
  timezone: z.string().trim().refine(isValidTimezone, "validation.invalidTimezone"),
  monthly_income: optionalNonNegativeMoneySchema,
  monthly_savings_goal: optionalNonNegativeMoneySchema,
  reminder_time: z
    .string()
    .regex(/^\d{2}:\d{2}(?::\d{2})?$/, "validation.invalidTime")
    .default("18:00"),
  reminder_enabled: z.boolean().default(false),
  notifications_consent: z.boolean().default(false),
});

export const dailyLogSchema = z.object({
  log_date: isoDateSchema,
  status: z.literal("no_spending").default("no_spending"),
});

export const historyQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  startDate: isoDateSchema.optional(),
  endDate: isoDateSchema.optional(),
  categoryId: uuidSchema.optional(),
  type: transactionTypeSchema.optional(),
  needWant: needWantSchema.optional(),
  memberId: z.string().trim().max(64).optional(),
  offset: z.coerce.number().int().min(0).max(50000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const syncOperationSchema = z.discriminatedUnion("entity", [
  z.object({
    seq: z.number().int().optional(),
    entity: z.literal("transaction"),
    op: z.enum(["upsert", "delete"]),
    record_id: uuidSchema,
    client_tx_id: uuidSchema,
    client_updated_at: z.string().datetime(),
    payload: z.object({
      id: uuidSchema.optional(),
      client_tx_id: uuidSchema,
      household_id: uuidSchema.nullable().optional(),
      category_id: uuidSchema.nullable().optional(),
      goal_id: uuidSchema.nullable().optional(),
      import_batch_id: uuidSchema.nullable().optional(),
      type: transactionTypeSchema,
      amount: positiveMoneySchema,
      currency: z.string().trim().min(3).max(6).optional(),
      item: optionalTrimmedText(200),
      note: optionalTrimmedText(1000),
      tx_date: isoDateSchema,
      tx_at: z.string().datetime().optional(),
      need_want: needWantSchema.nullable().optional(),
      is_private: z.boolean().optional().default(false),
      source: transactionSourceSchema.optional().default("manual"),
      deleted_at: z.string().datetime().nullable().optional(),
    }),
  }),
  z.object({
    seq: z.number().int().optional(),
    entity: z.literal("daily_log"),
    op: z.enum(["upsert", "delete"]),
    record_id: z.string().min(1),
    client_updated_at: z.string().datetime(),
    payload: z.object({
      log_date: isoDateSchema,
      status: z.literal("no_spending").default("no_spending"),
    }),
  }),
]);

export const syncBatchSchema = z.object({
  operations: z.array(syncOperationSchema).max(100),
});
