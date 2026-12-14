import type { AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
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
  SqlCategoryBucket,
  SqlDailySummaryRow,
  SqlMonthlySummaryRow,
  SqlWeeklySummaryRow,
} from "@/lib/offline/db";
import { addDaysIso, daysInMonth } from "@/lib/recurring/schedule";

export type MemberFilterValue = "all" | "me" | string;

export interface PeriodSummaryFilter {
  txDate?: string;
  monthKey?: string;
  startDate?: string;
  endDate?: string;
  categoryId?: string;
  type?: "income" | "expense" | "goal_transfer" | "";
  needWant?: "need" | "want" | "";
  queryText?: string;
}

/**
 * Filters transactions consistently across Dashboard (/), /today, /history, and /analytics
 * for the active household member filter while guaranteeing co-member private entries are excluded.
 */
export function filterTransactionsByMember(
  transactions: LocalTransaction[],
  options: {
    viewerUserId?: string | null;
    memberFilter?: MemberFilterValue;
  }
): LocalTransaction[] {
  const filter = options.memberFilter ?? "all";
  const viewerId = options.viewerUserId ?? null;

  return transactions.filter((tx) => {
    if (tx.deleted_at) return false;
    if (viewerId && tx.user_id !== viewerId && tx.is_private) {
      return false;
    }
    if (filter === "all") return true;
    if (filter === "me") {
      return viewerId ? tx.user_id === viewerId : true;
    }
    return tx.user_id === filter;
  });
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
    if (tx.type === "income") {
      count += 1;
      incomeMinor = addMinor(incomeMinor, minor);
    } else if (tx.type === "expense") {
      count += 1;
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

const aggShortMonthFmtCache = new Map<string, Intl.DateTimeFormat>();
const aggDayLabelFmtCache = new Map<string, Intl.DateTimeFormat>();
const aggMonthYearFmtCache = new Map<string, Intl.DateTimeFormat>();

function getAggShortMonthFmt(bcp47: string): Intl.DateTimeFormat {
  let fmt = aggShortMonthFmtCache.get(bcp47);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(bcp47, { month: "short", timeZone: "UTC" });
    aggShortMonthFmtCache.set(bcp47, fmt);
  }
  return fmt;
}

function getAggDayLabelFmt(bcp47: string): Intl.DateTimeFormat {
  let fmt = aggDayLabelFmtCache.get(bcp47);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(bcp47, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    aggDayLabelFmtCache.set(bcp47, fmt);
  }
  return fmt;
}

function getAggMonthYearFmt(bcp47: string): Intl.DateTimeFormat {
  let fmt = aggMonthYearFmtCache.get(bcp47);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(bcp47, {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    aggMonthYearFmtCache.set(bcp47, fmt);
  }
  return fmt;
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
  const monthFmt = getAggShortMonthFmt(bcp47);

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
    if (tx.type !== "income" && tx.type !== "expense") continue;
    const minor = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    const signed = tx.type === "income" ? minor : -minor;
    dailyDelta.set(tx.tx_date, (dailyDelta.get(tx.tx_date) ?? BigInt(0)) + signed);
  }

  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";
  const dayFmt = getAggDayLabelFmt(bcp47);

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

export { deriveDisplayNameAndInitials } from "@/lib/format/user-display";

export type PeriodMode = "day" | "week" | "month";
export type WeekStartDay = "sunday" | "monday" | "saturday";

function weekStartToDowIndex(weekStartDay: WeekStartDay): number {
  if (weekStartDay === "sunday") return 0;
  if (weekStartDay === "saturday") return 6;
  return 1;
}

export function getWeekRangeForDate(
  dateStr: string,
  weekStartDay: WeekStartDay = "monday"
): { weekStart: string; weekEnd: string } {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const startDow = weekStartToDowIndex(weekStartDay);
  const diffDays = (dow - startDow + 7) % 7;
  const weekStart = addDaysIso(dateStr, -diffDays);
  const weekEnd = addDaysIso(weekStart, 6);
  return { weekStart, weekEnd };
}

export function getMonthRange(monthKey: string): {
  monthStart: string;
  monthEnd: string;
} {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = daysInMonth(y, m);
  return {
    monthStart: `${monthKey}-01`,
    monthEnd: `${monthKey}-${String(lastDay).padStart(2, "0")}`,
  };
}

export interface PeriodBounds {
  mode: PeriodMode;
  anchorDate: string;
  startDate: string;
  endDate: string;
  prevStartDate: string;
  prevEndDate: string;
  monthKey: string;
  prevMonthKey: string;
  weekStart: string;
  prevWeekStart: string;
}

export function getPeriodBounds(
  mode: PeriodMode,
  anchorDate: string,
  weekStartDay: WeekStartDay = "monday"
): PeriodBounds {
  const monthKey = anchorDate.slice(0, 7);
  const prevMonthKey = shiftMonthKey(monthKey, -1);
  const { weekStart, weekEnd } = getWeekRangeForDate(anchorDate, weekStartDay);
  const prevWeekStart = addDaysIso(weekStart, -7);

  if (mode === "day") {
    const prevDay = addDaysIso(anchorDate, -1);
    return {
      mode,
      anchorDate,
      startDate: anchorDate,
      endDate: anchorDate,
      prevStartDate: prevDay,
      prevEndDate: prevDay,
      monthKey,
      prevMonthKey,
      weekStart,
      prevWeekStart,
    };
  }

  if (mode === "week") {
    return {
      mode,
      anchorDate,
      startDate: weekStart,
      endDate: weekEnd,
      prevStartDate: prevWeekStart,
      prevEndDate: addDaysIso(weekStart, -1),
      monthKey,
      prevMonthKey,
      weekStart,
      prevWeekStart,
    };
  }

  const { monthStart, monthEnd } = getMonthRange(monthKey);
  const prevRange = getMonthRange(prevMonthKey);
  return {
    mode,
    anchorDate,
    startDate: monthStart,
    endDate: monthEnd,
    prevStartDate: prevRange.monthStart,
    prevEndDate: prevRange.monthEnd,
    monthKey,
    prevMonthKey,
    weekStart,
    prevWeekStart,
  };
}

export function shiftPeriodAnchor(
  mode: PeriodMode,
  anchorDate: string,
  delta: -1 | 1,
  weekStartDay: WeekStartDay = "monday"
): string {
  if (mode === "day") {
    return addDaysIso(anchorDate, delta);
  }
  if (mode === "week") {
    const { weekStart } = getWeekRangeForDate(anchorDate, weekStartDay);
    return addDaysIso(weekStart, delta * 7);
  }
  const shiftedMonth = shiftMonthKey(anchorDate.slice(0, 7), delta);
  return `${shiftedMonth}-01`;
}

export interface SavingsRateMetric {
  available: boolean;
  percentValue: number | null;
  label: string;
}

/**
 * Computes savings rate (balance / income) strictly when positive income exists.
 * Returns available=false when income <= 0 to avoid division by zero.
 */
export function computeSavingsRate(
  balanceMinor: bigint,
  incomeMinor: bigint
): SavingsRateMetric {
  if (incomeMinor <= BigInt(0)) {
    return { available: false, percentValue: null, label: "-" };
  }
  const scaledTenths = (balanceMinor * BigInt(1000)) / incomeMinor;
  const pct = Number(scaledTenths) / 10;
  const formatted = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
  return {
    available: true,
    percentValue: pct,
    label: `${formatted}%`,
  };
}

export interface NeedsWantsSlice {
  key: "need" | "want" | "untagged";
  amountMinor: bigint;
  amountDecimal: string;
  valueNumber: number;
  percentage: number;
  color: string;
  pattern: ChartPatternKind;
}

export interface NeedsWantsSplit {
  totalExpenseMinor: bigint;
  totalExpenseDecimal: string;
  needsMinor: bigint;
  wantsMinor: bigint;
  untaggedMinor: bigint;
  slices: NeedsWantsSlice[];
}

export function buildNeedsWantsSplitFromTotals({
  needsMinor,
  wantsMinor,
  untaggedMinor,
  currency = "INR",
}: {
  needsMinor: bigint;
  wantsMinor: bigint;
  untaggedMinor: bigint;
  currency?: string;
}): NeedsWantsSplit {
  const totalExpenseMinor = needsMinor + wantsMinor + untaggedMinor;
  const rawEntries: Array<{
    key: "need" | "want" | "untagged";
    minor: bigint;
    color: string;
    pattern: ChartPatternKind;
  }> = [
    { key: "need", minor: needsMinor, color: "var(--chart-1)", pattern: "solid" },
    { key: "want", minor: wantsMinor, color: "var(--chart-2)", pattern: "diagonal" },
    { key: "untagged", minor: untaggedMinor, color: "var(--chart-6)", pattern: "dots" },
  ];

  const slices: NeedsWantsSlice[] = rawEntries
    .filter((item) => item.minor > BigInt(0))
    .map((item) => {
      const decimal = minorToDecimalString(item.minor, currency);
      const percentage =
        totalExpenseMinor > BigInt(0)
          ? Math.round(Number((item.minor * BigInt(1000)) / totalExpenseMinor) / 10)
          : 0;
      return {
        key: item.key,
        amountMinor: item.minor,
        amountDecimal: decimal,
        valueNumber: Number(decimal),
        percentage,
        color: item.color,
        pattern: item.pattern,
      };
    });

  return {
    totalExpenseMinor,
    totalExpenseDecimal: minorToDecimalString(totalExpenseMinor, currency),
    needsMinor,
    wantsMinor,
    untaggedMinor,
    slices,
  };
}

export function buildNeedsWantsSplit({
  transactions,
  startDate,
  endDate,
  currency = "INR",
}: {
  transactions: LocalTransaction[];
  startDate: string;
  endDate: string;
  currency?: string;
}): NeedsWantsSplit {
  let needsMinor = BigInt(0);
  let wantsMinor = BigInt(0);
  let untaggedMinor = BigInt(0);

  for (const tx of transactions) {
    if (tx.deleted_at || tx.type !== "expense") continue;
    if (tx.tx_date < startDate || tx.tx_date > endDate) continue;
    const minor = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    if (tx.need_want === "need") needsMinor += minor;
    else if (tx.need_want === "want") wantsMinor += minor;
    else untaggedMinor += minor;
  }

  return buildNeedsWantsSplitFromTotals({
    needsMinor,
    wantsMinor,
    untaggedMinor,
    currency,
  });
}

export function buildCategorySpendFromBuckets({
  buckets,
  categories,
  currency = "INR",
  locale = "en",
  uncategorizedLabel = "Other",
}: {
  buckets: SqlCategoryBucket[];
  categories: LocalCategory[];
  currency?: string;
  locale?: AppLocale;
  uncategorizedLabel?: string;
}): { totalMinor: bigint; totalDecimal: string; slices: CategorySpendSlice[] } {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const merged = new Map<string, bigint>();
  let totalMinor = BigInt(0);

  for (const b of buckets) {
    const minor = parseDecimalMoneyToMinor(String(b.total_out ?? "0"), currency);
    if (minor <= BigInt(0)) continue;
    const key = b.category_id && catMap.has(b.category_id) ? b.category_id : "other";
    merged.set(key, (merged.get(key) ?? BigInt(0)) + minor);
    totalMinor += minor;
  }

  const sorted = [...merged.entries()].sort((a, b) =>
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

export function buildPeriodCategorySpend({
  transactions,
  categories,
  startDate,
  endDate,
  currency = "INR",
  locale = "en",
  uncategorizedLabel = "Other",
}: {
  transactions: LocalTransaction[];
  categories: LocalCategory[];
  startDate: string;
  endDate: string;
  currency?: string;
  locale?: AppLocale;
  uncategorizedLabel?: string;
}): { totalMinor: bigint; totalDecimal: string; slices: CategorySpendSlice[] } {
  const bucketMap = new Map<string, bigint>();

  for (const tx of transactions) {
    if (tx.deleted_at || tx.type !== "expense") continue;
    if (tx.tx_date < startDate || tx.tx_date > endDate) continue;
    const key = tx.category_id ?? "other";
    const minor = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    bucketMap.set(key, (bucketMap.get(key) ?? BigInt(0)) + minor);
  }

  const buckets: SqlCategoryBucket[] = [...bucketMap.entries()].map(
    ([categoryId, outMinor]) => {
      const dec = minorToDecimalString(outMinor, currency);
      return {
        category_id: categoryId === "other" ? null : categoryId,
        total_in: "0.00",
        total_out: dec,
        balance: `-${dec}`,
        count: 1,
      };
    }
  );

  return buildCategorySpendFromBuckets({
    buckets,
    categories,
    currency,
    locale,
    uncategorizedLabel,
  });
}

export interface DailyInOutPoint {
  date: string;
  dayLabel: string;
  incomeMinor: bigint;
  expenseMinor: bigint;
  netMinor: bigint;
  dailyNetMinor: bigint;
  cumulativeNetMinor: bigint;
  incomeDecimal: string;
  expenseDecimal: string;
  netDecimal: string;
  cumulativeNetDecimal: string;
  incomeNumber: number;
  expenseNumber: number;
  valueNumber: number;
}

export function buildDailyInOutSeries({
  startDate,
  endDate,
  dailySummaries,
  transactions,
  currency = "INR",
  locale = "en",
  shortWeekday = false,
}: {
  startDate: string;
  endDate: string;
  dailySummaries?: SqlDailySummaryRow[] | null;
  transactions?: LocalTransaction[];
  currency?: string;
  locale?: AppLocale;
  shortWeekday?: boolean;
}): DailyInOutPoint[] {
  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";
  const labelFmt = new Intl.DateTimeFormat(
    bcp47,
    shortWeekday
      ? { weekday: "short", day: "numeric", timeZone: "UTC" }
      : { month: "short", day: "numeric", timeZone: "UTC" }
  );

  const byDate = new Map<string, { inMinor: bigint; outMinor: bigint }>();

  if (dailySummaries) {
    for (const row of dailySummaries) {
      if (row.period_date < startDate || row.period_date > endDate) continue;
      byDate.set(row.period_date, {
        inMinor: parseDecimalMoneyToMinor(String(row.total_in), currency),
        outMinor: parseDecimalMoneyToMinor(String(row.total_out), currency),
      });
    }
  } else if (transactions) {
    for (const tx of transactions) {
      if (tx.deleted_at || tx.tx_date < startDate || tx.tx_date > endDate) continue;
      if (tx.type !== "income" && tx.type !== "expense") continue;
      const minor = parseDecimalMoneyToMinor(
        String(tx.amount),
        tx.currency || currency
      );
      const cur = byDate.get(tx.tx_date) ?? {
        inMinor: BigInt(0),
        outMinor: BigInt(0),
      };
      if (tx.type === "income") cur.inMinor += minor;
      else cur.outMinor += minor;
      byDate.set(tx.tx_date, cur);
    }
  }

  const points: DailyInOutPoint[] = [];
  let runningNet = BigInt(0);
  let cursor = startDate;

  while (cursor <= endDate && points.length < 40) {
    const [y, m, d] = cursor.split("-").map(Number);
    const dayData = byDate.get(cursor) ?? {
      inMinor: BigInt(0),
      outMinor: BigInt(0),
    };
    const netMinor = dayData.inMinor - dayData.outMinor;
    runningNet += netMinor;

    const incomeDecimal = minorToDecimalString(dayData.inMinor, currency);
    const expenseDecimal = minorToDecimalString(dayData.outMinor, currency);
    const netDecimal = minorToDecimalString(netMinor, currency);
    const cumulativeNetDecimal = minorToDecimalString(runningNet, currency);

    points.push({
      date: cursor,
      dayLabel: labelFmt.format(new Date(Date.UTC(y, m - 1, d))),
      incomeMinor: dayData.inMinor,
      expenseMinor: dayData.outMinor,
      netMinor,
      dailyNetMinor: netMinor,
      cumulativeNetMinor: runningNet,
      incomeDecimal,
      expenseDecimal,
      netDecimal,
      cumulativeNetDecimal,
      incomeNumber: Number(incomeDecimal),
      expenseNumber: Number(expenseDecimal),
      valueNumber: Number(cumulativeNetDecimal),
    });

    cursor = addDaysIso(cursor, 1);
  }

  return points;
}

export function buildSixMonthSeriesFromMonthlySql({
  monthlySummaries,
  endMonthKey,
  currency = "INR",
  locale = "en",
}: {
  monthlySummaries: SqlMonthlySummaryRow[];
  endMonthKey: string;
  currency?: string;
  locale?: AppLocale;
}): MonthlyBalancePoint[] {
  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";
  const monthFmt = new Intl.DateTimeFormat(bcp47, {
    month: "short",
    timeZone: "UTC",
  });
  const monthMap = new Map(monthlySummaries.map((m) => [m.month_key, m]));
  const points: MonthlyBalancePoint[] = [];

  for (let offset = -5; offset <= 0; offset += 1) {
    const mk = shiftMonthKey(endMonthKey, offset);
    const [y, m] = mk.split("-").map(Number);
    const label = monthFmt.format(new Date(Date.UTC(y, m - 1, 1)));
    const row = monthMap.get(mk);

    const incomeMinor = row
      ? parseDecimalMoneyToMinor(String(row.total_in), currency)
      : BigInt(0);
    const expenseMinor = row
      ? parseDecimalMoneyToMinor(String(row.total_out), currency)
      : BigInt(0);
    const netMinor = incomeMinor - expenseMinor;
    const incomeDecimal = minorToDecimalString(incomeMinor, currency);
    const expenseDecimal = minorToDecimalString(expenseMinor, currency);
    const netDecimal = minorToDecimalString(netMinor, currency);

    points.push({
      monthKey: mk,
      label,
      incomeMinor,
      expenseMinor,
      netMinor,
      netDecimal,
      incomeDecimal,
      expenseDecimal,
      valueNumber: Number(netDecimal),
    });
  }

  return points;
}

export interface PeriodAnalyticsViewModel {
  bounds: PeriodBounds;
  totals: PeriodSummaryTotals;
  prevTotals: PeriodSummaryTotals;
  comparison: MonthOverMonthChange;
  savingsRate: SavingsRateMetric;
  categorySpend: {
    totalMinor: bigint;
    totalDecimal: string;
    slices: CategorySpendSlice[];
  };
  needsWants: NeedsWantsSplit;
  dailySeries: DailyInOutPoint[];
  sixMonthSeries: MonthlyBalancePoint[];
  monthComparisonRows: Array<{
    monthKey: string;
    label: string;
    incomeDecimal: string;
    expenseDecimal: string;
    netDecimal: string;
    netMinor: bigint;
    momChange: MonthOverMonthChange;
  }>;
  usesServerSummary: boolean;
}

function totalsFromRow(
  row:
    | Pick<SqlDailySummaryRow, "total_in" | "total_out" | "balance" | "count">
    | undefined,
  currency: string
): PeriodSummaryTotals {
  const incomeMinor = row
    ? parseDecimalMoneyToMinor(String(row.total_in), currency)
    : BigInt(0);
  const expenseMinor = row
    ? parseDecimalMoneyToMinor(String(row.total_out), currency)
    : BigInt(0);
  const netMinor = incomeMinor - expenseMinor;
  return {
    count: row?.count ?? 0,
    incomeMinor,
    expenseMinor,
    netMinor,
    income: minorToDecimalString(incomeMinor, currency),
    expense: minorToDecimalString(expenseMinor, currency),
    net: minorToDecimalString(netMinor, currency),
  };
}

/**
 * Unified Dashboard + Analytics view-model builder.
 * Prefers server SQL view summaries (supporting unlimited transactions) when cached & synced;
 * falls back seamlessly to local Dexie/in-memory transactions when offline or unsynced.
 */
export function buildPeriodViewModel({
  mode,
  anchorDate,
  todayDate,
  weekStartDay = "monday",
  currency = "INR",
  locale = "en",
  uncategorizedLabel = "Other",
  summaryCache = null,
  transactions = [],
  categories = [],
  pendingTransactionCount = 0,
}: {
  mode: PeriodMode;
  anchorDate: string;
  todayDate: string;
  weekStartDay?: WeekStartDay;
  currency?: string;
  locale?: AppLocale;
  uncategorizedLabel?: string;
  summaryCache?: LocalSummaryCache | null;
  transactions?: LocalTransaction[];
  categories?: LocalCategory[];
  pendingTransactionCount?: number;
}): PeriodAnalyticsViewModel {
  const bounds = getPeriodBounds(mode, anchorDate, weekStartDay);
  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";
  const monthYearFmt = new Intl.DateTimeFormat(bcp47, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  const canUseServerCache =
    Boolean(summaryCache) &&
    pendingTransactionCount === 0 &&
    !hasTransactionsMissingFromCache(summaryCache, bounds);

  let totals: PeriodSummaryTotals;
  let prevTotals: PeriodSummaryTotals;
  let categorySpend: {
    totalMinor: bigint;
    totalDecimal: string;
    slices: CategorySpendSlice[];
  };
  let needsWants: NeedsWantsSplit;
  let dailySeries: DailyInOutPoint[];
  let sixMonthSeries: MonthlyBalancePoint[];
  const usesServerSummary = Boolean(canUseServerCache && summaryCache);

  if (canUseServerCache && summaryCache) {
    const dailyMap = new Map(summaryCache.daily.map((d) => [d.period_date, d]));
    const weeklyMap = new Map(summaryCache.weekly.map((w) => [w.week_start, w]));
    const monthlyMap = new Map(summaryCache.monthly.map((m) => [m.month_key, m]));

    if (mode === "day") {
      const curRow = dailyMap.get(bounds.startDate);
      const prevRow = dailyMap.get(bounds.prevStartDate);
      totals = totalsFromRow(curRow, currency);
      prevTotals = totalsFromRow(prevRow, currency);
      categorySpend = buildCategorySpendFromBuckets({
        buckets: curRow?.category_totals ?? [],
        categories,
        currency,
        locale,
        uncategorizedLabel,
      });
      needsWants = buildNeedsWantsSplitFromTotals({
        needsMinor: parseDecimalMoneyToMinor(curRow?.needs_total ?? "0", currency),
        wantsMinor: parseDecimalMoneyToMinor(curRow?.wants_total ?? "0", currency),
        untaggedMinor: parseDecimalMoneyToMinor(
          curRow?.untagged_spend ?? "0",
          currency
        ),
        currency,
      });
      dailySeries = buildDailyInOutSeries({
        startDate: bounds.startDate,
        endDate: bounds.endDate,
        dailySummaries: summaryCache.daily,
        currency,
        locale,
      });
    } else if (mode === "week") {
      const curRow = weeklyMap.get(bounds.weekStart);
      const prevRow = weeklyMap.get(bounds.prevWeekStart);
      totals = totalsFromRow(curRow, currency);
      prevTotals = totalsFromRow(prevRow, currency);
      categorySpend = buildCategorySpendFromBuckets({
        buckets: curRow?.category_totals ?? [],
        categories,
        currency,
        locale,
        uncategorizedLabel,
      });
      needsWants = buildNeedsWantsSplitFromTotals({
        needsMinor: parseDecimalMoneyToMinor(curRow?.needs_total ?? "0", currency),
        wantsMinor: parseDecimalMoneyToMinor(curRow?.wants_total ?? "0", currency),
        untaggedMinor: parseDecimalMoneyToMinor(
          curRow?.untagged_spend ?? "0",
          currency
        ),
        currency,
      });
      dailySeries = buildDailyInOutSeries({
        startDate: bounds.startDate,
        endDate: bounds.endDate,
        dailySummaries: summaryCache.daily,
        currency,
        locale,
        shortWeekday: true,
      });
    } else {
      const curRow = monthlyMap.get(bounds.monthKey);
      const prevRow = monthlyMap.get(bounds.prevMonthKey);
      totals = totalsFromRow(curRow, currency);
      prevTotals = totalsFromRow(prevRow, currency);
      categorySpend = buildCategorySpendFromBuckets({
        buckets: curRow?.category_totals ?? [],
        categories,
        currency,
        locale,
        uncategorizedLabel,
      });
      needsWants = buildNeedsWantsSplitFromTotals({
        needsMinor: parseDecimalMoneyToMinor(curRow?.needs_total ?? "0", currency),
        wantsMinor: parseDecimalMoneyToMinor(curRow?.wants_total ?? "0", currency),
        untaggedMinor: parseDecimalMoneyToMinor(
          curRow?.untagged_spend ?? "0",
          currency
        ),
        currency,
      });
      const chartEndDate =
        bounds.monthKey === todayDate.slice(0, 7) && todayDate < bounds.endDate
          ? todayDate
          : bounds.endDate;
      dailySeries = buildDailyInOutSeries({
        startDate: bounds.startDate,
        endDate: chartEndDate,
        dailySummaries: summaryCache.daily,
        currency,
        locale,
      });
    }

    sixMonthSeries = buildSixMonthSeriesFromMonthlySql({
      monthlySummaries: summaryCache.monthly,
      endMonthKey: bounds.monthKey,
      currency,
      locale,
    });
  } else {
    totals = computePeriodTotals({
      transactions,
      currency,
      filter: { startDate: bounds.startDate, endDate: bounds.endDate },
    });
    prevTotals = computePeriodTotals({
      transactions,
      currency,
      filter: { startDate: bounds.prevStartDate, endDate: bounds.prevEndDate },
    });
    categorySpend = buildPeriodCategorySpend({
      transactions,
      categories,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      currency,
      locale,
      uncategorizedLabel,
    });
    needsWants = buildNeedsWantsSplit({
      transactions,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      currency,
    });
    const chartEndDate =
      mode === "month" &&
      bounds.monthKey === todayDate.slice(0, 7) &&
      todayDate < bounds.endDate
        ? todayDate
        : bounds.endDate;
    dailySeries = buildDailyInOutSeries({
      startDate: bounds.startDate,
      endDate: chartEndDate,
      transactions,
      currency,
      locale,
      shortWeekday: mode === "week",
    });
    sixMonthSeries = buildSixMonthBalanceSeries({
      transactions,
      endMonthKey: bounds.monthKey,
      currency,
      locale,
    });
  }

  // Defer 6-month MoM table computation on Dashboard unless /analytics reads `monthComparisonRows`
  let cachedMonthComparisonRows: Array<{
    monthKey: string;
    label: string;
    incomeDecimal: string;
    expenseDecimal: string;
    netDecimal: string;
    netMinor: bigint;
    momChange: MonthOverMonthChange;
  }> | null = null;
  const getMonthComparisonRows = () => {
    if (cachedMonthComparisonRows) return cachedMonthComparisonRows;
    const sevenMonthsSeries = (() => {
      const earliestPrev = shiftMonthKey(bounds.monthKey, -6);
      if (canUseServerCache && summaryCache) {
        const mRow = summaryCache.monthly.find((m) => m.month_key === earliestPrev);
        return [
          totalsFromRow(mRow, currency).netMinor,
          ...sixMonthSeries.map((p) => p.netMinor),
        ];
      }
      const baseTotals = computePeriodTotals({
        transactions,
        currency,
        filter: { monthKey: earliestPrev },
      });
      return [baseTotals.netMinor, ...sixMonthSeries.map((p) => p.netMinor)];
    })();

    const monthYearFmt = getAggMonthYearFmt(LOCALE_LABELS[locale]?.bcp47 ?? "en-US");
    cachedMonthComparisonRows = sixMonthSeries.map((pt, idx) => {
      const [y, m] = pt.monthKey.split("-").map(Number);
      const prevNet = sevenMonthsSeries[idx] ?? BigInt(0);
      return {
        monthKey: pt.monthKey,
        label: monthYearFmt.format(new Date(Date.UTC(y, m - 1, 1))),
        incomeDecimal: pt.incomeDecimal,
        expenseDecimal: pt.expenseDecimal,
        netDecimal: pt.netDecimal,
        netMinor: pt.netMinor,
        momChange: computeMonthOverMonthChange(pt.netMinor, prevNet),
      };
    });
    return cachedMonthComparisonRows;
  };

  const comparison = computeMonthOverMonthChange(totals.netMinor, prevTotals.netMinor);
  const savingsRate = computeSavingsRate(totals.netMinor, totals.incomeMinor);

  return {
    bounds,
    totals,
    prevTotals,
    comparison,
    savingsRate,
    categorySpend,
    needsWants,
    dailySeries,
    sixMonthSeries,
    get monthComparisonRows() {
      return getMonthComparisonRows();
    },
    usesServerSummary,
  };
}

function hasTransactionsMissingFromCache(
  cache: LocalSummaryCache | null,
  bounds: PeriodBounds
): boolean {
  if (!cache) return true;
  if (
    cache.daily.length === 0 &&
    cache.weekly.length === 0 &&
    cache.monthly.length === 0
  ) {
    return false;
  }
  const oldestMonthly = cache.monthly[cache.monthly.length - 1]?.month_key;
  if (cache.monthly.length >= 60 && oldestMonthly && bounds.monthKey < oldestMonthly) {
    return true;
  }
  const oldestDaily = cache.daily[cache.daily.length - 1]?.period_date;
  if (
    bounds.mode === "day" &&
    cache.daily.length >= 450 &&
    oldestDaily &&
    bounds.startDate < oldestDaily
  ) {
    return true;
  }
  return false;
}
