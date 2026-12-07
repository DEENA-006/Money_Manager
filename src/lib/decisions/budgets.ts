import type { AppLocale } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
  subtractMinor,
} from "@/lib/money/amount";
import type {
  LocalCategory,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import type { BudgetRecord } from "@/lib/decisions/types";

export type BudgetSeverity = "safe" | "warn" | "over";

export interface BudgetProgressItem {
  id: string;
  categoryId: string | null;
  label: string;
  icon: string | null;
  isOverall: boolean;
  limitMinor: bigint;
  limitDecimal: string;
  spentMinor: bigint;
  spentDecimal: string;
  remainingMinor: bigint;
  remainingDecimal: string;
  percentage: number;
  clampedBarPct: number;
  severity: BudgetSeverity;
  reached80: boolean;
  reached100: boolean;
  alert80Enabled: boolean;
  alert100Enabled: boolean;
}

/**
 * Threshold rules matching Phase 4 specification:
 * - green ("safe"): strictly under 75%
 * - orange ("warn"): 75% to 100% inclusive
 * - red ("over"): strictly over 100%
 */
export function getBudgetSeverity(percentage: number): BudgetSeverity {
  if (percentage < 75) return "safe";
  if (percentage <= 100) return "warn";
  return "over";
}

/**
 * Extracts per-category expense totals and overall monthly expense total
 * strictly from active 'expense' transactions (never including 'goal_transfer').
 */
export function computeMonthlyExpenseByCategory({
  transactions,
  categories,
  summaryCache,
  monthKey,
  currency = "INR",
  pendingTransactionCount = 0,
}: {
  transactions: LocalTransaction[];
  categories: LocalCategory[];
  summaryCache?: LocalSummaryCache | null;
  monthKey: string;
  currency?: string;
  pendingTransactionCount?: number;
}): {
  totalExpenseMinor: bigint;
  byCategory: Map<string | null, bigint>;
} {
  const cachedMonth =
    pendingTransactionCount === 0
      ? summaryCache?.monthly.find((m) => m.month_key === monthKey)
      : undefined;

  if (cachedMonth) {
    const byCategory = new Map<string | null, bigint>();
    for (const bucket of cachedMonth.category_totals ?? []) {
      const catMinor = parseDecimalMoneyToMinor(String(bucket.total_out), currency);
      if (catMinor > BigInt(0)) {
        const key = bucket.category_id ?? null;
        byCategory.set(key, addMinor(byCategory.get(key) ?? BigInt(0), catMinor));
      }
    }
    return {
      totalExpenseMinor: parseDecimalMoneyToMinor(
        String(cachedMonth.total_out),
        currency
      ),
      byCategory,
    };
  }

  let totalExpenseMinor = BigInt(0);
  const byCategory = new Map<string | null, bigint>();
  const knownCats = new Set(categories.map((c) => c.id));

  for (const tx of transactions) {
    if (tx.deleted_at) continue;
    if (tx.type !== "expense") continue;
    if (!tx.tx_date.startsWith(`${monthKey}-`)) continue;

    const minor = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    totalExpenseMinor = addMinor(totalExpenseMinor, minor);
    const key = tx.category_id && knownCats.has(tx.category_id) ? tx.category_id : null;
    byCategory.set(key, addMinor(byCategory.get(key) ?? BigInt(0), minor));
  }

  return { totalExpenseMinor, byCategory };
}

export function computeBudgetProgressList({
  budgets,
  categories,
  totalExpenseMinor,
  byCategory,
  currency = "INR",
  locale = "en",
  overallLabel,
  uncategorizedLabel,
}: {
  budgets: BudgetRecord[];
  categories: LocalCategory[];
  totalExpenseMinor: bigint;
  byCategory: Map<string | null, bigint>;
  currency?: string;
  locale?: AppLocale;
  overallLabel: string;
  uncategorizedLabel: string;
}): BudgetProgressItem[] {
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const items: BudgetProgressItem[] = budgets.map((b) => {
    const isOverall = b.category_id === null;
    const cat = b.category_id ? catMap.get(b.category_id) : undefined;
    const label = isOverall
      ? overallLabel
      : cat
        ? resolveCategoryLabel(cat, locale)
        : uncategorizedLabel;

    const limitMinor = parseDecimalMoneyToMinor(String(b.amount), currency);
    const spentMinor = isOverall
      ? totalExpenseMinor
      : (byCategory.get(b.category_id) ?? BigInt(0));
    const remainingMinor = subtractMinor(limitMinor, spentMinor);

    const rawTenths =
      limitMinor > BigInt(0) ? Number((spentMinor * BigInt(1000)) / limitMinor) : 0;
    const percentage = Math.round(rawTenths) / 10;
    const severity = getBudgetSeverity(percentage);

    return {
      id: b.id,
      categoryId: b.category_id,
      label,
      icon: cat?.icon ?? null,
      isOverall,
      limitMinor,
      limitDecimal: minorToDecimalString(limitMinor, currency),
      spentMinor,
      spentDecimal: minorToDecimalString(spentMinor, currency),
      remainingMinor,
      remainingDecimal: minorToDecimalString(remainingMinor, currency),
      percentage,
      clampedBarPct: Math.min(100, Math.max(0, percentage)),
      severity,
      reached80: percentage >= 80 && percentage < 100,
      reached100: percentage >= 100,
      alert80Enabled: b.alert_80_enabled,
      alert100Enabled: b.alert_100_enabled,
    };
  });

  return items.sort((a, b) => {
    if (a.isOverall !== b.isOverall) return a.isOverall ? -1 : 1;
    if (b.percentage !== a.percentage) return b.percentage - a.percentage;
    return a.label.localeCompare(b.label);
  });
}
