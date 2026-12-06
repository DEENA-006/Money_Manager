import type { AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
  subtractMinor,
} from "@/lib/money/amount";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";

export interface PeriodSummaryFilter {
  txDate?: string;
  monthKey?: string;
  startDate?: string;
  endDate?: string;
  categoryId?: string;
  type?: "income" | "expense" | "";
  needWant?: "need" | "want" | "";
  queryText?: string;
}

export interface PeriodSummaryTotals {
  count: number;
  incomeMinor: bigint;
  expenseMinor: bigint;
  netMinor: bigint;
  income: string;
  expense: string;
  net: string;
}

/**
 * Computes exact minor-unit totals across any slice of active transactions.
 * Shared by Dashboard (/), Today (/today), and History (/history) so totals match identically.
 */
export function computePeriodTotals({
  transactions,
  currency = "INR",
  filter,
}: {
  transactions: LocalTransaction[];
  currency?: string;
  filter?: PeriodSummaryFilter;
}): PeriodSummaryTotals {
  const q = filter?.queryText?.trim().toLowerCase() ?? "";
  let incomeMinor = BigInt(0);
  let expenseMinor = BigInt(0);
  let count = 0;

  for (const tx of transactions) {
    if (tx.deleted_at) continue;
    if (filter?.txDate && tx.tx_date !== filter.txDate) continue;
    if (filter?.monthKey && !tx.tx_date.startsWith(`${filter.monthKey}-`)) continue;
    if (filter?.startDate && tx.tx_date < filter.startDate) continue;
    if (filter?.endDate && tx.tx_date > filter.endDate) continue;
    if (filter?.categoryId && tx.category_id !== filter.categoryId) continue;
    if (filter?.type && tx.type !== filter.type) continue;
    if (filter?.needWant && tx.need_want !== filter.needWant) continue;
    if (q) {
      const inItem = (tx.item ?? "").toLowerCase().includes(q);
      const inNote = (tx.note ?? "").toLowerCase().includes(q);
      if (!inItem && !inNote) continue;
    }

    const minor = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    count += 1;
    if (tx.type === "income") {
      incomeMinor = addMinor(incomeMinor, minor);
    } else {
      expenseMinor = addMinor(expenseMinor, minor);
    }
  }

  const netMinor = subtractMinor(incomeMinor, expenseMinor);

  return {
    count,
    incomeMinor,
    expenseMinor,
    netMinor,
    income: minorToDecimalString(incomeMinor, currency),
    expense: minorToDecimalString(expenseMinor, currency),
    net: minorToDecimalString(netMinor, currency),
  };
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = monthKey.split("-");
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + deltaMonths, 1));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export interface MonthOverMonthChange {
  label: string;
  direction: "up" | "down" | "flat" | "none";
  percentValue: number | null;
}

/**
 * Computes percentage change vs the previous period without Infinity or NaN.
 * Returns "-" when the baseline period is 0.
 */
export function computeMonthOverMonthChange(
  currentMinor: bigint,
  previousMinor: bigint
): MonthOverMonthChange {
  if (previousMinor === BigInt(0)) {
    return { label: "-", direction: "none", percentValue: null };
  }

  const absPrev = previousMinor < BigInt(0) ? -previousMinor : previousMinor;
  const diff = currentMinor - previousMinor;
  if (diff === BigInt(0)) {
    return { label: "0%", direction: "flat", percentValue: 0 };
  }

  // Scaled by 10 for single decimal precision using integer BigInt arithmetic
  const scaledTenths = (diff * BigInt(1000)) / absPrev;
  const pct = Number(scaledTenths) / 10;
  const formatted = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
  return {
    label: pct > 0 ? `+${formatted}%` : `${formatted}%`,
    direction: pct > 0 ? "up" : "down",
    percentValue: pct,
  };
}

export interface MonthlyBalancePoint {
  monthKey: string;
  label: string;
  incomeMinor: bigint;
  expenseMinor: bigint;
  netMinor: bigint;
  netDecimal: string;
  incomeDecimal: string;
  expenseDecimal: string;
  valueNumber: number;
}

export function buildSixMonthBalanceSeries({
  transactions,
  endMonthKey,
  currency = "INR",
  locale = "en",
}: {
  transactions: LocalTransaction[];
  endMonthKey: string;
  currency?: string;
  locale?: AppLocale;
}): MonthlyBalancePoint[] {
  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";
  const monthFmt = new Intl.DateTimeFormat(bcp47, {
    month: "short",
    timeZone: "UTC",
  });

  const points: MonthlyBalancePoint[] = [];
  for (let offset = -5; offset <= 0; offset += 1) {
    const mk = shiftMonthKey(endMonthKey, offset);
    const [y, m] = mk.split("-").map(Number);
    const label = monthFmt.format(new Date(Date.UTC(y, m - 1, 1)));
    const summary = computePeriodTotals({
      transactions,
      currency,
      filter: { monthKey: mk },
    });

    points.push({
      monthKey: mk,
      label,
      incomeMinor: summary.incomeMinor,
      expenseMinor: summary.expenseMinor,
      netMinor: summary.netMinor,
      netDecimal: summary.net,
      incomeDecimal: summary.income,
      expenseDecimal: summary.expense,
      valueNumber: Number(summary.net),
    });
  }

  return points;
}

export interface CumulativeNetPoint {
  date: string;
  dayLabel: string;
  dailyNetMinor: bigint;
  cumulativeNetMinor: bigint;
  cumulativeNetDecimal: string;
  valueNumber: number;
}

export function buildMonthlyCumulativeNetSeries({
  transactions,
  monthKey,
  todayDate,
  currency = "INR",
  locale = "en",
}: {
  transactions: LocalTransaction[];
  monthKey: string;
  todayDate: string;
  currency?: string;
  locale?: AppLocale;
}): CumulativeNetPoint[] {
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const isCurrentMonth = todayDate.startsWith(`${monthKey}-`);
  const lastDay = isCurrentMonth
    ? Math.min(Number(todayDate.slice(8, 10)), daysInMonth)
    : daysInMonth;

  const dailyDelta = new Map<string, bigint>();
  for (const tx of transactions) {
    if (tx.deleted_at || !tx.tx_date.startsWith(`${monthKey}-`)) continue;
    const minor = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    const signed = tx.type === "income" ? minor : -minor;
    dailyDelta.set(tx.tx_date, (dailyDelta.get(tx.tx_date) ?? BigInt(0)) + signed);
  }

  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";
  const dayFmt = new Intl.DateTimeFormat(bcp47, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

  const points: CumulativeNetPoint[] = [];
  let running = BigInt(0);

  for (let day = 1; day <= Math.max(1, lastDay); day += 1) {
    const iso = `${monthKey}-${String(day).padStart(2, "0")}`;
    const delta = dailyDelta.get(iso) ?? BigInt(0);
    running = running + delta;
    const decimal = minorToDecimalString(running, currency);
    points.push({
      date: iso,
      dayLabel: dayFmt.format(new Date(Date.UTC(year, month - 1, day))),
      dailyNetMinor: delta,
      cumulativeNetMinor: running,
      cumulativeNetDecimal: decimal,
      valueNumber: Number(decimal),
    });
  }

  return points;
}

export type ChartPatternKind =
  "solid" | "diagonal" | "dots" | "cross" | "vertical" | "horizontal";

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
] as const;

const CHART_PATTERNS: readonly ChartPatternKind[] = [
  "solid",
  "diagonal",
  "dots",
  "cross",
  "vertical",
  "horizontal",
] as const;

export interface CategorySpendSlice {
  categoryId: string;
  label: string;
  icon: string;
  amountMinor: bigint;
  amountDecimal: string;
  valueNumber: number;
  percentage: number;
  color: string;
  pattern: ChartPatternKind;
}

export function buildMonthlyCategorySpend({
  transactions,
  categories,
  monthKey,
  currency = "INR",
  locale = "en",
  uncategorizedLabel = "Other",
}: {
  transactions: LocalTransaction[];
  categories: LocalCategory[];
  monthKey: string;
  currency?: string;
  locale?: AppLocale;
  uncategorizedLabel?: string;
}): { totalMinor: bigint; totalDecimal: string; slices: CategorySpendSlice[] } {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const totalsByCat = new Map<string, bigint>();
  let totalMinor = BigInt(0);

  for (const tx of transactions) {
    if (tx.deleted_at || tx.type !== "expense") continue;
    if (!tx.tx_date.startsWith(`${monthKey}-`)) continue;

    const key = tx.category_id && catMap.has(tx.category_id) ? tx.category_id : "other";
    const minor = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    totalsByCat.set(key, (totalsByCat.get(key) ?? BigInt(0)) + minor);
    totalMinor = totalMinor + minor;
  }

  const sorted = [...totalsByCat.entries()].sort((a, b) =>
    a[1] === b[1] ? 0 : a[1] > b[1] ? -1 : 1
  );

  const slices: CategorySpendSlice[] = sorted.map(([catKey, minor], idx) => {
    const cat = catKey === "other" ? null : (catMap.get(catKey) ?? null);
    const decimal = minorToDecimalString(minor, currency);
    const pct =
      totalMinor > BigInt(0)
        ? Math.round(Number((minor * BigInt(1000)) / totalMinor) / 10)
        : 0;

    return {
      categoryId: catKey,
      label: cat ? resolveCategoryLabel(cat, locale) : uncategorizedLabel,
      icon: cat?.icon ?? "circle-ellipsis",
      amountMinor: minor,
      amountDecimal: decimal,
      valueNumber: Number(decimal),
      percentage: pct,
      color: CHART_COLORS[idx % CHART_COLORS.length],
      pattern: CHART_PATTERNS[idx % CHART_PATTERNS.length],
    };
  });

  return {
    totalMinor,
    totalDecimal: minorToDecimalString(totalMinor, currency),
    slices,
  };
}

export function getRecentTransactions(
  transactions: LocalTransaction[],
  limit = 4
): LocalTransaction[] {
  return [...transactions]
    .filter((tx) => !tx.deleted_at)
    .sort((a, b) =>
      b.tx_date === a.tx_date
        ? b.tx_at.localeCompare(a.tx_at)
        : b.tx_date.localeCompare(a.tx_date)
    )
    .slice(0, limit);
}

export function getGreetingBucketForTimezone(
  now: Date,
  timezone: string
): "morning" | "afternoon" | "evening" {
  try {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour12: false,
      hour: "numeric",
    }).format(now);
    const hour = Number(hourStr) % 24;
    if (hour < 12) return "morning";
    if (hour < 17) return "afternoon";
    return "evening";
  } catch {
    return "morning";
  }
}

export function deriveDisplayNameAndInitials(
  displayName?: string | null,
  email?: string | null
): { name: string | null; initials: string } {
  const cleanName = displayName?.trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    const initials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : cleanName.slice(0, 2).toUpperCase();
    return { name: cleanName, initials };
  }

  const local = email?.split("@")[0]?.trim();
  if (local) {
    const words = local
      .replace(/[._-]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
    const formatted = words.join(" ");
    const initials =
      words.length >= 2
        ? `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
        : formatted.slice(0, 2).toUpperCase();
    return { name: formatted || null, initials: initials || "U" };
  }

  return { name: null, initials: "U" };
}
