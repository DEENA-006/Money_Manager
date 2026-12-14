import { z } from "@/lib/validation/zod";
import {
  isoDateSchema,
  needWantSchema,
  transactionTypeSchema,
  uuidSchema,
} from "@/lib/validation/phase1";

export const REPORT_TAB_VALUES = ["day", "week", "month"] as const;
export type ReportTab = (typeof REPORT_TAB_VALUES)[number];

export const REPORT_DEFAULT_RANGE_VALUES = [
  "this_month",
  "last_month",
  "last_7_days",
  "last_30_days",
  "last_6_months",
] as const;
export type ReportDefaultRange = (typeof REPORT_DEFAULT_RANGE_VALUES)[number];

export const REPORT_CHART_IDS = [
  "overview",
  "category_breakdown",
  "needs_wants",
  "trend_6m",
  "budget_pace",
  "weekday_pattern",
  "top_expenses",
  "pivot_table",
] as const;
export type ReportChartId = (typeof REPORT_CHART_IDS)[number];

export const REPORT_GROUP_BY_VALUES = [
  "day",
  "week",
  "month",
  "category",
  "weekday",
] as const;
export type ReportGroupBy = (typeof REPORT_GROUP_BY_VALUES)[number];

export const reportTabSchema = z.enum(REPORT_TAB_VALUES);
export const reportDefaultRangeSchema = z.enum(REPORT_DEFAULT_RANGE_VALUES);
export const reportChartIdSchema = z.enum(REPORT_CHART_IDS);

export const reportNeedWantFilterSchema = z.union([
  needWantSchema,
  z.literal("untagged"),
  z.literal("all"),
]);
export type ReportNeedWantFilter = z.infer<typeof reportNeedWantFilterSchema>;

export const reportTxTypeFilterSchema = z.union([
  transactionTypeSchema,
  z.literal("all"),
]);
export type ReportTxTypeFilter = z.infer<typeof reportTxTypeFilterSchema>;

export const reportFiltersSchema = z.object({
  dateFrom: isoDateSchema,
  dateTo: isoDateSchema,
  groupBy: z.enum(REPORT_GROUP_BY_VALUES).default("day"),
  categoryIds: z.array(uuidSchema).max(50).default([]),
  needWant: reportNeedWantFilterSchema.default("all"),
  memberIds: z.array(uuidSchema).max(20).default([]),
  txType: reportTxTypeFilterSchema.default("all"),
});

export type ReportFiltersInput = z.infer<typeof reportFiltersSchema>;

export const reportQuerySchema = z.object({
  tab: reportTabSchema.default("month"),
  dateFrom: isoDateSchema,
  dateTo: isoDateSchema,
  groupBy: z.enum(REPORT_GROUP_BY_VALUES).default("day"),
  categoryIds: z.array(uuidSchema).max(50).optional().default([]),
  needWant: reportNeedWantFilterSchema.optional().default("all"),
  memberIds: z.array(uuidSchema).max(20).optional().default([]),
  txType: reportTxTypeFilterSchema.optional().default("all"),
});

export const savedReportViewCreateSchema = z.object({
  name: z.string().trim().min(1, "validation.required").max(80),
  tab: reportTabSchema.default("month"),
  filters: z.object({
    dateFrom: isoDateSchema,
    dateTo: isoDateSchema,
    categoryIds: z.array(uuidSchema).max(50).default([]),
    needWant: reportNeedWantFilterSchema.default("all"),
    memberIds: z.array(uuidSchema).max(20).default([]),
    txType: reportTxTypeFilterSchema.default("all"),
    presetRange: reportDefaultRangeSchema.optional(),
  }),
});

export const reportShareCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  tab: reportTabSchema,
  dateFrom: isoDateSchema,
  dateTo: isoDateSchema,
  currency: z.string().trim().min(3).max(6),
  numberFormat: z.enum(["auto", "indian", "standard"]).default("auto"),
  locale: z.enum(["en", "ta", "hi"]).default("en"),
  totals: z.object({
    totalIn: z.string(),
    totalOut: z.string(),
    goalTransfers: z.string(),
    balance: z.string(),
    savingsRatePercent: z.number().nullable(),
    count: z.number().int().min(0),
  }),
  categories: z
    .array(
      z.object({
        label: z.string(),
        totalOut: z.string(),
        percentage: z.number(),
        count: z.number().int(),
      })
    )
    .max(30),
  asOfIso: z.string().datetime(),
});
