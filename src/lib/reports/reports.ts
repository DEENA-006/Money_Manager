import type { AppLocale } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import {
  buildCatchUpMonthGrid,
  computeStreakAndMissedDays,
  type CalendarDayStatus,
  type StreakSummary,
} from "@/lib/streak/calendar";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
  subtractMinor,
} from "@/lib/money/amount";
import {
  buildCategorySpendFromBuckets,
  buildNeedsWantsSplitFromTotals,
  buildSixMonthSeriesFromMonthlySql,
  computeMonthOverMonthChange,
  computeSavingsRate,
  filterTransactionsByMember,
  getWeekRangeForDate,
  shiftMonthKey,
  type CategorySpendSlice,
  type MemberFilterValue,
  type MonthOverMonthChange,
  type MonthlyBalancePoint,
  type NeedsWantsSplit,
  type WeekStartDay,
} from "@/lib/dashboard/aggregations";
import {
  computeBudgetProgressList,
  computeMonthlyExpenseByCategory,
  type BudgetProgressItem,
} from "@/lib/decisions/budgets";
import { computeGoalProgress, type GoalProgressSummary } from "@/lib/decisions/goals";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import type { LocalCategory, LocalDailyLog, LocalTransaction } from "@/lib/offline/db";
import { addDaysIso, daysInMonth } from "@/lib/recurring/schedule";
import type {
  ReportChartId,
  ReportDefaultRange,
  ReportNeedWantFilter,
  ReportTab,
  ReportTxTypeFilter,
} from "@/lib/validation/phase8";

export const REPORT_CACHE_INVALIDATE_EVENT = "mm:reports-invalidate";

export interface ReportFilterState {
  tab: ReportTab;
  dateFrom: string;
  dateTo: string;
  categoryIds: string[];
  needWant: ReportNeedWantFilter;
  memberId: MemberFilterValue;
  txType: ReportTxTypeFilter;
}

export interface ReportSeriesPoint {
  key: string;
  label: string;
  totalInDecimal: string;
  totalOutDecimal: string;
  goalTransfersDecimal: string;
  balanceDecimal: string;
  incomeNumber: number;
  expenseNumber: number;
  balanceNumber: number;
  count: number;
}

export interface ReportWeekdayPoint {
  dow: number; // 0 = Sun .. 6 = Sat
  label: string;
  totalOutDecimal: string;
  expenseNumber: number;
  count: number;
}

export interface ReportCumulativeBudgetPoint {
  date: string;
  label: string;
  cumulativeSpendNumber: number;
  cumulativeSpendDecimal: string;
  budgetLineNumber: number | null;
  budgetLineDecimal: string | null;
}

export interface ReportPivotRow {
  categoryId: string | null;
  label: string;
  monthTotalsDecimal: Record<string, string>;
  totalDecimal: string;
  totalMinor: bigint;
}

export interface ReportTopExpenseItem {
  id: string;
  txDate: string;
  item: string | null;
  categoryId: string | null;
  categoryLabel: string;
  needWant: "need" | "want" | null;
  amountDecimal: string;
  userId: string;
}

export interface ReportComparisonSummary {
  labelKey: "previousWeekday" | "previousWeek" | "previousMonth";
  previousIncomeDecimal: string;
  previousExpenseDecimal: string;
  previousBalanceDecimal: string;
  incomeChange: MonthOverMonthChange;
  expenseChange: MonthOverMonthChange;
  balanceChange: MonthOverMonthChange;
}

export interface ReportCategorySlice extends CategorySpendSlice {
  count: number;
}

export interface StudioReportModel {
  asOfIso: string;
  filters: ReportFilterState;
  totals: {
    incomeDecimal: string;
    expenseDecimal: string;
    goalTransfersDecimal: string;
    balanceDecimal: string;
    incomeMinor: bigint;
    expenseMinor: bigint;
    balanceMinor: bigint;
    needsDecimal: string;
    wantsDecimal: string;
    untaggedDecimal: string;
    savingsRate: number | null;
    count: number;
  };
  series: ReportSeriesPoint[];
  categoryBreakdown: ReportCategorySlice[];
  needsWantsSplit: NeedsWantsSplit;
  comparison: ReportComparisonSummary;
  busiestSpendingDay: { date: string; totalOutDecimal: string } | null;
  dayTimeline: LocalTransaction[];
  topExpenses: ReportTopExpenseItem[];
  weekdayPattern: ReportWeekdayPoint[];
  sixMonthTrend: MonthlyBalancePoint[];
  cumulativeBudgetSeries: ReportCumulativeBudgetPoint[];
  budgetItems: BudgetProgressItem[];
  goalSummaries: GoalProgressSummary[];
  pivotMonths: string[];
  pivotRows: ReportPivotRow[];
  pivotColumnTotalsDecimal: Record<string, string>;
  pivotGrandTotalDecimal: string;
}

export interface CalendarHeatmapDay {
  date: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  totalInDecimal: string;
  totalOutDecimal: string;
  txCount: number;
  status: CalendarDayStatus;
  heatLevel: 0 | 1 | 2 | 3 | 4;
}

export interface CalendarMonthHeatmap {
  year: number;
  month: number;
  monthKey: string;
  maxSpendDecimal: string;
  totalMonthSpendDecimal: string;
  totalMonthIncomeDecimal: string;
  days: CalendarHeatmapDay[];
  streak: StreakSummary;
}

// Month-level memoized cache invalidated on transaction mutations
const monthReportCache = new Map<
  string,
  { cachedAtMs: number; report: StudioReportModel }
>();
const MONTH_CACHE_TTL_MS = 60_000;

export function buildReportCacheKey(
  userId: string,
  filters: ReportFilterState,
  locale: AppLocale,
  currency: string
): string {
  return JSON.stringify({
    userId,
    tab: filters.tab,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    categoryIds: [...filters.categoryIds].sort(),
    needWant: filters.needWant,
    memberId: filters.memberId,
    txType: filters.txType,
    locale,
    currency,
  });
}

export function getCachedStudioReport(cacheKey: string): StudioReportModel | null {
  const hit = monthReportCache.get(cacheKey);
  if (!hit) return null;
  if (Date.now() - hit.cachedAtMs > MONTH_CACHE_TTL_MS) {
    monthReportCache.delete(cacheKey);
    return null;
  }
  return hit.report;
}

export function setCachedStudioReport(
  cacheKey: string,
  report: StudioReportModel
): void {
  if (monthReportCache.size > 64) {
    const oldestKey = monthReportCache.keys().next().value;
    if (oldestKey) monthReportCache.delete(oldestKey);
  }
  monthReportCache.set(cacheKey, { cachedAtMs: Date.now(), report });
}

export function invalidateReportCache(userId?: string): void {
  if (!userId) {
    monthReportCache.clear();
  } else {
    for (const key of monthReportCache.keys()) {
      if (key.includes(`"userId":"${userId}"`)) {
        monthReportCache.delete(key);
      }
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(REPORT_CACHE_INVALIDATE_EVENT));
  }
}

export function resolveReportPresetRange(
  preset: ReportDefaultRange,
  todayDate: string
): { dateFrom: string; dateTo: string } {
  const monthKey = todayDate.slice(0, 7);
  if (preset === "last_month") {
    const prevMonth = shiftMonthKey(monthKey, -1);
    const [py, pm] = prevMonth.split("-").map(Number);
    return {
      dateFrom: `${prevMonth}-01`,
      dateTo: `${prevMonth}-${String(daysInMonth(py, pm)).padStart(2, "0")}`,
    };
  }
  if (preset === "last_7_days") {
    return {
      dateFrom: addDaysIso(todayDate, -6),
      dateTo: todayDate,
    };
  }
  if (preset === "last_30_days") {
    return {
      dateFrom: addDaysIso(todayDate, -29),
      dateTo: todayDate,
    };
  }
  if (preset === "last_6_months") {
    const startMonth = shiftMonthKey(monthKey, -5);
    return {
      dateFrom: `${startMonth}-01`,
      dateTo: todayDate,
    };
  }
  // this_month
  const [y, m] = monthKey.split("-").map(Number);
  return {
    dateFrom: `${monthKey}-01`,
    dateTo: `${monthKey}-${String(daysInMonth(y, m)).padStart(2, "0")}`,
  };
}

export function resolveInitialRangeForTab(
  tab: ReportTab,
  todayDate: string,
  weekStartDay: WeekStartDay
): { dateFrom: string; dateTo: string } {
  if (tab === "day") {
    return { dateFrom: todayDate, dateTo: todayDate };
  }
  if (tab === "week") {
    const range = getWeekRangeForDate(todayDate, weekStartDay);
    return { dateFrom: range.weekStart, dateTo: range.weekEnd };
  }
  return resolveReportPresetRange("this_month", todayDate);
}

export function isReportChartVisible(
  visibleCharts: readonly string[] | undefined,
  chartId: ReportChartId
): boolean {
  if (!visibleCharts || visibleCharts.length === 0) return true;
  return visibleCharts.includes(chartId);
}

/**
 * Applies the canonical Reports Studio filters while enforcing household privacy rules
 * (co-member `is_private = true` entries are always excluded).
 */
export function filterReportTransactions(
  transactions: LocalTransaction[],
  viewerUserId: string | null,
  filters: ReportFilterState
): LocalTransaction[] {
  const memberFiltered = filterTransactionsByMember(transactions, {
    viewerUserId,
    memberFilter: filters.memberId,
  });

  const catSet = filters.categoryIds.length > 0 ? new Set(filters.categoryIds) : null;

  return memberFiltered.filter((tx) => {
    if (tx.tx_date < filters.dateFrom || tx.tx_date > filters.dateTo) {
      return false;
    }
    if (catSet && (!tx.category_id || !catSet.has(tx.category_id))) {
      return false;
    }
    if (filters.needWant === "untagged") {
      if (tx.need_want !== null && tx.need_want !== undefined) return false;
    } else if (filters.needWant === "need" || filters.needWant === "want") {
      if (tx.need_want !== filters.needWant) return false;
    }
    if (filters.txType !== "all" && tx.type !== filters.txType) {
      return false;
    }
    return true;
  });
}

function getShortWeekdayLabel(dow: number, locale: AppLocale): string {
  const baseSunday = new Date(Date.UTC(2026, 0, 4 + dow, 12, 0, 0)); // Jan 4 2026 is Sunday
  const intlLocale = locale === "ta" ? "ta-IN" : locale === "hi" ? "hi-IN" : "en-IN";
  return new Intl.DateTimeFormat(intlLocale, {
    weekday: "short",
    timeZone: "UTC",
  }).format(baseSunday);
}

function enumerateMonthKeysInRange(dateFrom: string, dateTo: string): string[] {
  const startMonth = dateFrom.slice(0, 7);
  const endMonth = dateTo.slice(0, 7);
  const out: string[] = [];
  let cursor = startMonth;
  let guard = 0;
  while (cursor <= endMonth && guard < 24) {
    out.push(cursor);
    cursor = shiftMonthKey(cursor, 1);
    guard += 1;
  }
  return out;
}

/**
 * Builds the full Phase 8 Reports Studio data model from transactions, categories,
 * budgets and goals using exact minor-unit arithmetic for full parity across
 * Dashboard (/), /today, /history, and /analytics.
 */
export function buildStudioReport(params: {
  transactions: LocalTransaction[];
  categories: LocalCategory[];
  budgets?: BudgetRecord[];
  goals?: SavingsGoalRecord[];
  viewerUserId: string | null;
  filters: ReportFilterState;
  currency?: string;
  locale?: AppLocale;
  uncategorizedLabel?: string;
  weekStartDay?: WeekStartDay;
  asOfIso?: string;
}): StudioReportModel {
  const currency = params.currency ?? "INR";
  const locale = params.locale ?? "en";
  const uncategorizedLabel = params.uncategorizedLabel ?? "Other";
  const weekStartDay = params.weekStartDay ?? "monday";
  const asOfIso = params.asOfIso ?? new Date().toISOString();
  const filters = params.filters;

  const filtered = filterReportTransactions(
    params.transactions,
    params.viewerUserId,
    filters
  );

  let incomeMinor = BigInt(0);
  let expenseMinor = BigInt(0);
  let goalTransfersMinor = BigInt(0);
  let needsMinor = BigInt(0);
  let wantsMinor = BigInt(0);
  let untaggedMinor = BigInt(0);
  let activeCount = 0;

  const catTotalsMap = new Map<
    string | null,
    { inMinor: bigint; outMinor: bigint; count: number }
  >();
  const seriesMap = new Map<
    string,
    { inMinor: bigint; outMinor: bigint; transferMinor: bigint; count: number }
  >();
  const weekdayMap = new Map<number, { outMinor: bigint; count: number }>();
  for (let d = 0; d < 7; d += 1) {
    weekdayMap.set(d, { outMinor: BigInt(0), count: 0 });
  }

  const minorCache = new Map<string, bigint>();
  const getTxMinor = (tx: LocalTransaction): bigint => {
    const cached = minorCache.get(tx.id);
    if (cached !== undefined) return cached;
    const parsed = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    minorCache.set(tx.id, parsed);
    return parsed;
  };

  for (const tx of filtered) {
    const minor = getTxMinor(tx);

    if (tx.type === "income") {
      incomeMinor = addMinor(incomeMinor, minor);
      activeCount += 1;
    } else if (tx.type === "expense") {
      expenseMinor = addMinor(expenseMinor, minor);
      activeCount += 1;
      if (tx.need_want === "need") {
        needsMinor = addMinor(needsMinor, minor);
      } else if (tx.need_want === "want") {
        wantsMinor = addMinor(wantsMinor, minor);
      } else {
        untaggedMinor = addMinor(untaggedMinor, minor);
      }
    } else if (tx.type === "goal_transfer") {
      goalTransfersMinor = addMinor(goalTransfersMinor, minor);
    }

    const catKey = tx.category_id ?? null;
    const catCur = catTotalsMap.get(catKey) ?? {
      inMinor: BigInt(0),
      outMinor: BigInt(0),
      count: 0,
    };
    if (tx.type === "income") catCur.inMinor = addMinor(catCur.inMinor, minor);
    if (tx.type === "expense") catCur.outMinor = addMinor(catCur.outMinor, minor);
    if (tx.type === "income" || tx.type === "expense") catCur.count += 1;
    catTotalsMap.set(catKey, catCur);

    const seriesKey =
      filters.tab === "month"
        ? tx.tx_date
        : filters.tab === "week"
          ? tx.tx_date
          : tx.tx_date;
    const sCur = seriesMap.get(seriesKey) ?? {
      inMinor: BigInt(0),
      outMinor: BigInt(0),
      transferMinor: BigInt(0),
      count: 0,
    };
    if (tx.type === "income") sCur.inMinor = addMinor(sCur.inMinor, minor);
    else if (tx.type === "expense") sCur.outMinor = addMinor(sCur.outMinor, minor);
    else if (tx.type === "goal_transfer") {
      sCur.transferMinor = addMinor(sCur.transferMinor, minor);
    }
    sCur.count += 1;
    seriesMap.set(seriesKey, sCur);

    if (tx.type === "expense") {
      const dt = new Date(`${tx.tx_date}T12:00:00Z`);
      const dow = dt.getUTCDay();
      const wCur = weekdayMap.get(dow) ?? { outMinor: BigInt(0), count: 0 };
      wCur.outMinor = addMinor(wCur.outMinor, minor);
      wCur.count += 1;
      weekdayMap.set(dow, wCur);
    }
  }

  let cachedSeries: ReportSeriesPoint[] | null = null;
  const getSeries = (): ReportSeriesPoint[] => {
    if (cachedSeries) return cachedSeries;
    // Fill continuous calendar days across range when <= 62 days for crisp daily charts
    const resultSeries: ReportSeriesPoint[] = [];
    let dayCursor = filters.dateFrom;
    let guard = 0;
    const continuousDays: string[] = [];
    while (dayCursor <= filters.dateTo && guard < 90) {
      continuousDays.push(dayCursor);
      dayCursor = addDaysIso(dayCursor, 1);
      guard += 1;
    }

    if (continuousDays.length > 0 && filters.dateTo <= dayCursor) {
      for (const d of continuousDays) {
        const sCur = seriesMap.get(d) ?? {
          inMinor: BigInt(0),
          outMinor: BigInt(0),
          transferMinor: BigInt(0),
          count: 0,
        };
        const bal = subtractMinor(sCur.inMinor, sCur.outMinor);
        const inDec = minorToDecimalString(sCur.inMinor, currency);
        const outDec = minorToDecimalString(sCur.outMinor, currency);
        const trDec = minorToDecimalString(sCur.transferMinor, currency);
        const balDec = minorToDecimalString(bal, currency);
        resultSeries.push({
          key: d,
          label: d.slice(5),
          totalInDecimal: inDec,
          totalOutDecimal: outDec,
          goalTransfersDecimal: trDec,
          balanceDecimal: balDec,
          incomeNumber: Number(inDec),
          expenseNumber: Number(outDec),
          balanceNumber: Number(balDec),
          count: sCur.count,
        });
      }
    } else {
      // Longer multi-month range -> group cleanly by month
      const months = enumerateMonthKeysInRange(filters.dateFrom, filters.dateTo);
      const monthBuckets = new Map<
        string,
        { inMinor: bigint; outMinor: bigint; transferMinor: bigint; count: number }
      >();
      for (const tx of filtered) {
        const mKey = tx.tx_date.slice(0, 7);
        const minor = getTxMinor(tx);
        const cur = monthBuckets.get(mKey) ?? {
          inMinor: BigInt(0),
          outMinor: BigInt(0),
          transferMinor: BigInt(0),
          count: 0,
        };
        if (tx.type === "income") cur.inMinor = addMinor(cur.inMinor, minor);
        else if (tx.type === "expense") cur.outMinor = addMinor(cur.outMinor, minor);
        else if (tx.type === "goal_transfer") {
          cur.transferMinor = addMinor(cur.transferMinor, minor);
        }
        cur.count += 1;
        monthBuckets.set(mKey, cur);
      }
      for (const mKey of months) {
        const cur = monthBuckets.get(mKey) ?? {
          inMinor: BigInt(0),
          outMinor: BigInt(0),
          transferMinor: BigInt(0),
          count: 0,
        };
        const bal = subtractMinor(cur.inMinor, cur.outMinor);
        const inDec = minorToDecimalString(cur.inMinor, currency);
        const outDec = minorToDecimalString(cur.outMinor, currency);
        const trDec = minorToDecimalString(cur.transferMinor, currency);
        const balDec = minorToDecimalString(bal, currency);
        resultSeries.push({
          key: mKey,
          label: mKey,
          totalInDecimal: inDec,
          totalOutDecimal: outDec,
          goalTransfersDecimal: trDec,
          balanceDecimal: balDec,
          incomeNumber: Number(inDec),
          expenseNumber: Number(outDec),
          balanceNumber: Number(balDec),
          count: cur.count,
        });
      }
    }
    cachedSeries = resultSeries;
    return cachedSeries;
  };

  let cachedCategoryBreakdown: ReportCategorySlice[] | null = null;
  const getCategoryBreakdown = (): ReportCategorySlice[] => {
    if (cachedCategoryBreakdown) return cachedCategoryBreakdown;
    const sqlBuckets = [...catTotalsMap.entries()].map(([categoryId, data]) => ({
      category_id: categoryId,
      total_in: minorToDecimalString(data.inMinor, currency),
      total_out: minorToDecimalString(data.outMinor, currency),
      balance: minorToDecimalString(
        subtractMinor(data.inMinor, data.outMinor),
        currency
      ),
      count: data.count,
    }));

    const { slices } = buildCategorySpendFromBuckets({
      buckets: sqlBuckets,
      categories: params.categories,
      locale,
      currency,
      uncategorizedLabel,
    });

    const countByCatKey = new Map<string, number>();
    for (const [k, v] of catTotalsMap.entries()) {
      countByCatKey.set(k ?? "other", v.count);
    }
    cachedCategoryBreakdown = slices.map((slice) => ({
      ...slice,
      count: countByCatKey.get(slice.categoryId) ?? 0,
    }));
    return cachedCategoryBreakdown;
  };

  // Period comparison baseline
  const baselineRange =
    filters.tab === "day"
      ? {
          dateFrom: addDaysIso(filters.dateFrom, -7),
          dateTo: addDaysIso(filters.dateTo, -7),
          labelKey: "previousWeekday" as const,
        }
      : filters.tab === "week"
        ? {
            dateFrom: addDaysIso(filters.dateFrom, -7),
            dateTo: addDaysIso(filters.dateTo, -7),
            labelKey: "previousWeek" as const,
          }
        : {
            dateFrom: `${shiftMonthKey(filters.dateFrom.slice(0, 7), -1)}-01`,
            dateTo: (() => {
              const pm = shiftMonthKey(filters.dateFrom.slice(0, 7), -1);
              const [y, m] = pm.split("-").map(Number);
              return `${pm}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
            })(),
            labelKey: "previousMonth" as const,
          };

  const baselineFiltered = filterReportTransactions(
    params.transactions,
    params.viewerUserId,
    {
      ...filters,
      dateFrom: baselineRange.dateFrom,
      dateTo: baselineRange.dateTo,
    }
  );
  let prevIn = BigInt(0);
  let prevOut = BigInt(0);
  for (const tx of baselineFiltered) {
    const minor = getTxMinor(tx);
    if (tx.type === "income") prevIn = addMinor(prevIn, minor);
    else if (tx.type === "expense") prevOut = addMinor(prevOut, minor);
  }
  const prevBal = subtractMinor(prevIn, prevOut);
  const balanceMinor = subtractMinor(incomeMinor, expenseMinor);

  const comparison: ReportComparisonSummary = {
    labelKey: baselineRange.labelKey,
    previousIncomeDecimal: minorToDecimalString(prevIn, currency),
    previousExpenseDecimal: minorToDecimalString(prevOut, currency),
    previousBalanceDecimal: minorToDecimalString(prevBal, currency),
    incomeChange: computeMonthOverMonthChange(incomeMinor, prevIn),
    expenseChange: computeMonthOverMonthChange(expenseMinor, prevOut),
    balanceChange: computeMonthOverMonthChange(balanceMinor, prevBal),
  };

  // Busiest spending day within selected range
  let busiestDay: { date: string; totalOutMinor: bigint } | null = null;
  for (const [d, sCur] of seriesMap.entries()) {
    if (sCur.outMinor <= BigInt(0)) continue;
    if (!busiestDay || sCur.outMinor > busiestDay.totalOutMinor) {
      busiestDay = { date: d, totalOutMinor: sCur.outMinor };
    }
  }

  const catMap = new Map(params.categories.map((c) => [c.id, c]));
  const endMonthKey = filters.dateTo.slice(0, 7);
  const sixMonths: string[] = [];
  for (let offset = -5; offset <= 0; offset += 1) {
    sixMonths.push(shiftMonthKey(endMonthKey, offset));
  }
  const trendStart = `${sixMonths[0]}-01`;
  const [ey, em] = endMonthKey.split("-").map(Number);

  let cachedTimeline: LocalTransaction[] | null = null;
  const getDayTimeline = (): LocalTransaction[] => {
    if (!cachedTimeline) {
      cachedTimeline = [...filtered].sort((a, b) =>
        `${b.tx_date}T${b.tx_at}`.localeCompare(`${a.tx_date}T${a.tx_at}`)
      );
    }
    return cachedTimeline;
  };

  let cachedTopExpenses: ReportTopExpenseItem[] | null = null;
  const getTopExpenses = (): ReportTopExpenseItem[] => {
    if (!cachedTopExpenses) {
      cachedTopExpenses = filtered
        .filter((tx) => tx.type === "expense")
        .sort((a, b) => {
          const diff = getTxMinor(b) - getTxMinor(a);
          if (diff !== BigInt(0)) return diff > BigInt(0) ? 1 : -1;
          return b.tx_date.localeCompare(a.tx_date);
        })
        .slice(0, 10)
        .map((tx) => {
          const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
          return {
            id: tx.id,
            txDate: tx.tx_date,
            item: tx.item,
            categoryId: tx.category_id,
            categoryLabel: cat ? resolveCategoryLabel(cat, locale) : uncategorizedLabel,
            needWant: tx.need_want,
            amountDecimal: minorToDecimalString(getTxMinor(tx), currency),
            userId: tx.user_id,
          };
        });
    }
    return cachedTopExpenses;
  };

  let cachedWeekdayPattern: ReportWeekdayPoint[] | null = null;
  const getWeekdayPattern = (): ReportWeekdayPoint[] => {
    if (!cachedWeekdayPattern) {
      const startDow =
        weekStartDay === "sunday" ? 0 : weekStartDay === "saturday" ? 6 : 1;
      const wp: ReportWeekdayPoint[] = [];
      for (let i = 0; i < 7; i += 1) {
        const dow = (startDow + i) % 7;
        const stats = weekdayMap.get(dow) ?? { outMinor: BigInt(0), count: 0 };
        const outDec = minorToDecimalString(stats.outMinor, currency);
        wp.push({
          dow,
          label: getShortWeekdayLabel(dow, locale),
          totalOutDecimal: outDec,
          expenseNumber: Number(outDec),
          count: stats.count,
        });
      }
      cachedWeekdayPattern = wp;
    }
    return cachedWeekdayPattern;
  };

  let cachedSixMonthTrend: MonthlyBalancePoint[] | null = null;
  const getSixMonthTrend = (): MonthlyBalancePoint[] => {
    if (!cachedSixMonthTrend) {
      const trendEnd = `${endMonthKey}-${String(daysInMonth(ey, em)).padStart(2, "0")}`;
      const trendFiltered = filterReportTransactions(
        params.transactions,
        params.viewerUserId,
        { ...filters, dateFrom: trendStart, dateTo: trendEnd }
      );
      const trendMonthlyBuckets = new Map<
        string,
        { inMinor: bigint; outMinor: bigint; count: number }
      >();
      for (const tx of trendFiltered) {
        const mk = tx.tx_date.slice(0, 7);
        const minor = getTxMinor(tx);
        const cur = trendMonthlyBuckets.get(mk) ?? {
          inMinor: BigInt(0),
          outMinor: BigInt(0),
          count: 0,
        };
        if (tx.type === "income") cur.inMinor = addMinor(cur.inMinor, minor);
        else if (tx.type === "expense") cur.outMinor = addMinor(cur.outMinor, minor);
        if (tx.type === "income" || tx.type === "expense") cur.count += 1;
        trendMonthlyBuckets.set(mk, cur);
      }
      cachedSixMonthTrend = buildSixMonthSeriesFromMonthlySql({
        monthlySummaries: [...trendMonthlyBuckets.entries()].map(([mk, val]) => ({
          month_key: mk,
          month_start: `${mk}-01`,
          total_in: minorToDecimalString(val.inMinor, currency),
          total_out: minorToDecimalString(val.outMinor, currency),
          balance: minorToDecimalString(
            subtractMinor(val.inMinor, val.outMinor),
            currency
          ),
          count: val.count,
          needs_total: "0.00",
          wants_total: "0.00",
          untagged_spend: "0.00",
          category_totals: [],
        })),
        endMonthKey,
        locale,
        currency,
      });
    }
    return cachedSixMonthTrend;
  };

  let cachedBudgetItems: BudgetProgressItem[] | null = null;
  const getBudgetItems = (): BudgetProgressItem[] => {
    if (!cachedBudgetItems) {
      const monthScopedForBudget = filterReportTransactions(
        params.transactions,
        params.viewerUserId,
        {
          ...filters,
          dateFrom: `${endMonthKey}-01`,
          dateTo: `${endMonthKey}-${String(daysInMonth(ey, em)).padStart(2, "0")}`,
        }
      );
      const { totalExpenseMinor: budgetSpentTotal, byCategory: budgetSpentByCat } =
        computeMonthlyExpenseByCategory({
          transactions: monthScopedForBudget,
          categories: params.categories,
          monthKey: endMonthKey,
          currency,
        });
      cachedBudgetItems = computeBudgetProgressList({
        budgets: params.budgets ?? [],
        categories: params.categories,
        totalExpenseMinor: budgetSpentTotal,
        byCategory: budgetSpentByCat,
        currency,
        locale,
        overallLabel: "Overall",
        uncategorizedLabel,
      });
    }
    return cachedBudgetItems;
  };

  let cachedGoalSummaries: GoalProgressSummary[] | null = null;
  const getGoalSummaries = (): GoalProgressSummary[] => {
    if (!cachedGoalSummaries) {
      cachedGoalSummaries = (params.goals ?? []).map((g) =>
        computeGoalProgress(g, filters.dateTo, currency)
      );
    }
    return cachedGoalSummaries;
  };

  let cachedCumulativeBudget: ReportCumulativeBudgetPoint[] | null = null;
  const getCumulativeBudget = (): ReportCumulativeBudgetPoint[] => {
    if (!cachedCumulativeBudget) {
      const items = getBudgetItems();
      const overallBudget = items.find((b) => b.isOverall);
      const overallBudgetMinor = overallBudget
        ? overallBudget.limitMinor
        : items.reduce((acc, r) => addMinor(acc, r.limitMinor), BigInt(0));
      const hasBudgetLine = overallBudgetMinor > BigInt(0);
      const budgetLineDecimal = hasBudgetLine
        ? minorToDecimalString(overallBudgetMinor, currency)
        : null;
      const budgetLineNumber = budgetLineDecimal ? Number(budgetLineDecimal) : null;

      let runningSpendMinor = BigInt(0);
      cachedCumulativeBudget = getSeries().map((pt) => {
        runningSpendMinor = addMinor(
          runningSpendMinor,
          parseDecimalMoneyToMinor(pt.totalOutDecimal, currency)
        );
        const dec = minorToDecimalString(runningSpendMinor, currency);
        return {
          date: pt.key,
          label: pt.label,
          cumulativeSpendDecimal: dec,
          cumulativeSpendNumber: Number(dec),
          budgetLineDecimal,
          budgetLineNumber,
        };
      });
    }
    return cachedCumulativeBudget;
  };

  interface PivotBundle {
    pivotMonths: string[];
    pivotRows: ReportPivotRow[];
    pivotColumnTotalsDecimal: Record<string, string>;
    pivotGrandTotalDecimal: string;
  }
  let cachedPivot: PivotBundle | null = null;
  const getPivot = (): PivotBundle => {
    if (cachedPivot) return cachedPivot;
    const pivotMonths =
      filters.dateFrom < trendStart
        ? enumerateMonthKeysInRange(filters.dateFrom, filters.dateTo)
        : sixMonths;
    const pivotStart = `${pivotMonths[0]}-01`;
    const [pyEnd, pmEnd] = pivotMonths[pivotMonths.length - 1].split("-").map(Number);
    const pivotEnd = `${pivotMonths[pivotMonths.length - 1]}-${String(
      daysInMonth(pyEnd, pmEnd)
    ).padStart(2, "0")}`;

    const pivotTx = filterReportTransactions(params.transactions, params.viewerUserId, {
      ...filters,
      dateFrom: pivotStart,
      dateTo: pivotEnd,
    }).filter((tx) => tx.type === "expense");

    const pivotMap = new Map<string, Map<string, bigint>>();
    const pivotColTotals = new Map<string, bigint>();
    let pivotGrandTotalMinor = BigInt(0);

    for (const mk of pivotMonths) {
      pivotColTotals.set(mk, BigInt(0));
    }

    for (const tx of pivotTx) {
      const catKey = tx.category_id ?? "__uncat__";
      const mk = tx.tx_date.slice(0, 7);
      const minor = getTxMinor(tx);

      const rowMap = pivotMap.get(catKey) ?? new Map<string, bigint>();
      rowMap.set(mk, addMinor(rowMap.get(mk) ?? BigInt(0), minor));
      pivotMap.set(catKey, rowMap);

      pivotColTotals.set(mk, addMinor(pivotColTotals.get(mk) ?? BigInt(0), minor));
      pivotGrandTotalMinor = addMinor(pivotGrandTotalMinor, minor);
    }

    const pivotRows: ReportPivotRow[] = [...pivotMap.entries()]
      .map(([catKey, monthMap]) => {
        const categoryId = catKey === "__uncat__" ? null : catKey;
        const cat = categoryId ? catMap.get(categoryId) : undefined;
        const label = cat ? resolveCategoryLabel(cat, locale) : uncategorizedLabel;
        const monthTotalsDecimal: Record<string, string> = {};
        let rowTotalMinor = BigInt(0);
        for (const mk of pivotMonths) {
          const mVal = monthMap.get(mk) ?? BigInt(0);
          monthTotalsDecimal[mk] = minorToDecimalString(mVal, currency);
          rowTotalMinor = addMinor(rowTotalMinor, mVal);
        }
        return {
          categoryId,
          label,
          monthTotalsDecimal,
          totalDecimal: minorToDecimalString(rowTotalMinor, currency),
          totalMinor: rowTotalMinor,
        };
      })
      .sort((a, b) =>
        b.totalMinor > a.totalMinor ? 1 : b.totalMinor < a.totalMinor ? -1 : 0
      );

    const pivotColumnTotalsDecimal: Record<string, string> = {};
    for (const mk of pivotMonths) {
      pivotColumnTotalsDecimal[mk] = minorToDecimalString(
        pivotColTotals.get(mk) ?? BigInt(0),
        currency
      );
    }

    cachedPivot = {
      pivotMonths,
      pivotRows,
      pivotColumnTotalsDecimal,
      pivotGrandTotalDecimal: minorToDecimalString(pivotGrandTotalMinor, currency),
    };
    return cachedPivot;
  };

  const savingsMetric = computeSavingsRate(balanceMinor, incomeMinor);
  const needsWantsSplit = buildNeedsWantsSplitFromTotals({
    needsMinor,
    wantsMinor,
    untaggedMinor,
    currency,
  });

  return {
    asOfIso,
    filters,
    totals: {
      incomeDecimal: minorToDecimalString(incomeMinor, currency),
      expenseDecimal: minorToDecimalString(expenseMinor, currency),
      goalTransfersDecimal: minorToDecimalString(goalTransfersMinor, currency),
      balanceDecimal: minorToDecimalString(balanceMinor, currency),
      incomeMinor,
      expenseMinor,
      balanceMinor,
      needsDecimal: minorToDecimalString(needsMinor, currency),
      wantsDecimal: minorToDecimalString(wantsMinor, currency),
      untaggedDecimal: minorToDecimalString(untaggedMinor, currency),
      savingsRate: savingsMetric.percentValue,
      count: activeCount,
    },
    get series() {
      return getSeries();
    },
    get categoryBreakdown() {
      return getCategoryBreakdown();
    },
    needsWantsSplit,
    comparison,
    busiestSpendingDay: busiestDay
      ? {
          date: busiestDay.date,
          totalOutDecimal: minorToDecimalString(busiestDay.totalOutMinor, currency),
        }
      : null,
    get dayTimeline() {
      return getDayTimeline();
    },
    get topExpenses() {
      return getTopExpenses();
    },
    get weekdayPattern() {
      return getWeekdayPattern();
    },
    get sixMonthTrend() {
      return getSixMonthTrend();
    },
    get cumulativeBudgetSeries() {
      return getCumulativeBudget();
    },
    get budgetItems() {
      return getBudgetItems();
    },
    get goalSummaries() {
      return getGoalSummaries();
    },
    get pivotMonths() {
      return getPivot().pivotMonths;
    },
    get pivotRows() {
      return getPivot().pivotRows;
    },
    get pivotColumnTotalsDecimal() {
      return getPivot().pivotColumnTotalsDecimal;
    },
    get pivotGrandTotalDecimal() {
      return getPivot().pivotGrandTotalDecimal;
    },
  };
}

/**
 * Builds the Phase 8 Calendar Month Heatmap combining missed-day catch-up grid
 * with per-day income/spend intensity levels (0..4) for non-colorblind cues.
 */
export function buildCalendarHeatmapMonth(params: {
  year: number;
  month: number;
  todayDate: string;
  transactions: LocalTransaction[];
  dailyLogs: LocalDailyLog[];
  viewerUserId: string | null;
  memberFilter?: MemberFilterValue;
  currency?: string;
  weekStartsOnMonday?: boolean;
}): CalendarMonthHeatmap {
  const currency = params.currency ?? "INR";
  const monthKey = `${params.year}-${String(params.month).padStart(2, "0")}`;
  const memberScoped = filterTransactionsByMember(params.transactions, {
    viewerUserId: params.viewerUserId,
    memberFilter: params.memberFilter ?? "all",
  });

  const txDatesList = [...new Set(memberScoped.map((t) => t.tx_date))];
  const noSpendDatesList = [
    ...new Set(
      params.dailyLogs.filter((d) => d.status === "no_spending").map((d) => d.log_date)
    ),
  ];

  const streak = computeStreakAndMissedDays({
    transactionDates: txDatesList,
    noSpendingDates: noSpendDatesList,
    todayDate: params.todayDate,
  });

  const catchUpCells = buildCatchUpMonthGrid({
    year: params.year,
    month1To12: params.month,
    weekStartDay: (params.weekStartsOnMonday ?? true) ? "monday" : "sunday",
    todayDate: params.todayDate,
    firstLoggedDate: streak.firstLoggedDate,
    transactionDates: new Set(txDatesList),
    noSpendingDates: new Set(noSpendDatesList),
  });

  const dayMap = new Map<
    string,
    { inMinor: bigint; outMinor: bigint; count: number }
  >();
  let totalMonthSpendMinor = BigInt(0);
  let totalMonthIncomeMinor = BigInt(0);
  let maxSpendMinor = BigInt(0);

  for (const tx of memberScoped) {
    if (!tx.tx_date.startsWith(`${monthKey}-`)) continue;
    const minor = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    const cur = dayMap.get(tx.tx_date) ?? {
      inMinor: BigInt(0),
      outMinor: BigInt(0),
      count: 0,
    };
    if (tx.type === "income") {
      cur.inMinor = addMinor(cur.inMinor, minor);
      totalMonthIncomeMinor = addMinor(totalMonthIncomeMinor, minor);
    } else if (tx.type === "expense") {
      cur.outMinor = addMinor(cur.outMinor, minor);
      totalMonthSpendMinor = addMinor(totalMonthSpendMinor, minor);
    }
    if (tx.type === "income" || tx.type === "expense") cur.count += 1;
    dayMap.set(tx.tx_date, cur);
  }

  for (const d of dayMap.values()) {
    if (d.outMinor > maxSpendMinor) {
      maxSpendMinor = d.outMinor;
    }
  }

  const days: CalendarHeatmapDay[] = catchUpCells.map((cell) => {
    const agg = dayMap.get(cell.date) ?? {
      inMinor: BigInt(0),
      outMinor: BigInt(0),
      count: 0,
    };
    let heatLevel: 0 | 1 | 2 | 3 | 4 = 0;
    if (agg.outMinor > BigInt(0) && maxSpendMinor > BigInt(0)) {
      const pct = Number((agg.outMinor * BigInt(100)) / maxSpendMinor);
      if (pct >= 75) heatLevel = 4;
      else if (pct >= 45) heatLevel = 3;
      else if (pct >= 20) heatLevel = 2;
      else heatLevel = 1;
    }

    return {
      date: cell.date,
      dayOfMonth: cell.dayNumber,
      inCurrentMonth: cell.inCurrentMonth,
      isToday: cell.date === params.todayDate,
      isFuture: cell.status === "future" || cell.date > params.todayDate,
      totalInDecimal: minorToDecimalString(agg.inMinor, currency),
      totalOutDecimal: minorToDecimalString(agg.outMinor, currency),
      txCount: agg.count,
      status: cell.status,
      heatLevel,
    };
  });

  return {
    year: params.year,
    month: params.month,
    monthKey,
    maxSpendDecimal: minorToDecimalString(maxSpendMinor, currency),
    totalMonthSpendDecimal: minorToDecimalString(totalMonthSpendMinor, currency),
    totalMonthIncomeDecimal: minorToDecimalString(totalMonthIncomeMinor, currency),
    days,
    streak,
  };
}
