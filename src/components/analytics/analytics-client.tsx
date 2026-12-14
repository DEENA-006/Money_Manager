"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  Clock,
  Minus,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { APP_CONFIG } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import {
  formatDateInTimezone,
  getLocalDateKeyInTimezone,
} from "@/lib/datetime/timezone";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { CategoryIcon } from "@/lib/categories/icons";
import { formatCurrency } from "@/lib/format/currency";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import {
  buildCategorySpendFromBuckets,
  buildDailyInOutSeries,
  buildNeedsWantsSplitFromTotals,
  buildPeriodViewModel,
  buildSixMonthSeriesFromMonthlySql,
  computeMonthOverMonthChange,
  computeSavingsRate,
  filterTransactionsByMember,
  shiftMonthKey,
  type DailyInOutPoint,
  type MemberFilterValue,
  type MonthOverMonthChange,
  type MonthlyBalancePoint,
  type PeriodMode,
  type WeekStartDay,
} from "@/lib/dashboard/aggregations";
import type {
  LocalCategory,
  LocalSettings,
  LocalShortcut,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import type { AnalyticsPeriodApiPayload } from "@/lib/analytics/server-summary";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useSync } from "@/components/providers/sync-provider";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import {
  TrendBadge,
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";
import { MonthlySpendCard } from "@/components/dashboard/monthly-spend-card";
import { PeriodControls } from "@/components/analytics/period-controls";
import { NeedsWantsCard } from "@/components/analytics/needs-wants-card";
import { MemberFilterBar } from "@/components/household/member-filter-bar";
import { FloatingAddButton } from "@/components/transactions/floating-add-button";
import { LazyQuickAddSheet } from "@/components/transactions/lazy-overlays";
import { RollingCurrency } from "@/components/motion/rolling-number";
import { ScrollSnapCarousel } from "@/components/motion/scroll-snap-carousel";
import {
  getElementRectSnapshot,
  useChangedHighlight,
  useMotion,
  type OriginRectSnapshot,
} from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface AnalyticsClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  hasHousehold: boolean;
  initialSettings: LocalSettings | null;
  initialTransactions?: LocalTransaction[];
  initialCategories?: LocalCategory[];
  initialShortcuts?: LocalShortcut[];
  initialSummaries?: LocalSummaryCache | null;
  initialTodayDate?: string;
}

function MomArrowCell({ change }: { change: MonthOverMonthChange }) {
  if (change.direction === "none") {
    return <span className="font-mono text-muted-foreground">-</span>;
  }
  const Icon =
    change.direction === "up"
      ? TrendingUp
      : change.direction === "down"
        ? TrendingDown
        : Minus;
  const colorClass =
    change.direction === "up"
      ? "text-income"
      : change.direction === "down"
        ? "text-expense"
        : "text-muted-foreground";
  return (
    <span
      className={cn(
        "inline-flex items-center justify-end gap-1 font-mono text-xs font-semibold tabular-nums",
        colorClass
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      <span>{change.label}</span>
    </span>
  );
}

export function AnalyticsClient({
  userId,
  userEmail,
  displayName = null,
  hasHousehold,
  initialSettings,
  initialTransactions = [],
  initialCategories = [],
  initialShortcuts = [],
  initialSummaries = null,
  initialTodayDate,
}: AnalyticsClientProps) {
  const { locale, t } = useI18n();
  const { isOnline } = useSync();
  const { isOff, isReduced } = useMotion();
  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";
  const uid = React.useId().replace(/:/g, "");

  const workspace = useWorkspaceData(userId, initialSettings, initialSummaries);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [sheetMounted, setSheetMounted] = React.useState(false);
  const [sheetOriginRect, setSheetOriginRect] =
    React.useState<OriginRectSnapshot | null>(null);
  const sheetTriggerRef = React.useRef<HTMLElement | null>(null);
  const openQuickAddSheet = React.useCallback((triggerEl?: HTMLElement | null) => {
    sheetTriggerRef.current = triggerEl ?? null;
    setSheetOriginRect(getElementRectSnapshot(triggerEl ?? null));
    setSheetMounted(true);
    setSheetOpen(true);
  }, []);

  const [periodFading, setPeriodFading] = React.useState(false);
  const periodFadeTimerRef = React.useRef<number | null>(null);
  React.useEffect(
    () => () => {
      if (periodFadeTimerRef.current !== null) {
        window.clearTimeout(periodFadeTimerRef.current);
      }
    },
    []
  );
  const triggerPeriodFade = React.useCallback(() => {
    if (isOff) return;
    setPeriodFading(true);
    if (periodFadeTimerRef.current !== null) {
      window.clearTimeout(periodFadeTimerRef.current);
    }
    periodFadeTimerRef.current = window.setTimeout(
      () => setPeriodFading(false),
      isReduced ? 120 : 220
    );
  }, [isOff, isReduced]);

  const effectiveSettings = workspace.settings ?? initialSettings;
  const timezone = effectiveSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = effectiveSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = effectiveSettings?.number_format ?? "auto";
  const weekStartDay = (effectiveSettings?.week_start_day ?? "monday") as WeekStartDay;

  const activeTransactions =
    workspace.transactions.length > 0 || !workspace.loading
      ? workspace.transactions
      : initialTransactions;
  const activeCategories =
    workspace.categories.length > 0 || !workspace.loading
      ? workspace.categories
      : initialCategories;
  const activeShortcuts =
    workspace.shortcuts.length > 0 || !workspace.loading
      ? workspace.shortcuts
      : initialShortcuts;
  const activeSummaries = workspace.summaries ?? initialSummaries;

  const isLoading =
    workspace.loading &&
    initialTransactions.length === 0 &&
    initialCategories.length === 0 &&
    !initialSummaries;

  const todayDate = React.useMemo(
    () => initialTodayDate ?? getLocalDateKeyInTimezone(new Date(), timezone),
    [initialTodayDate, timezone]
  );

  const [periodMode, setPeriodMode] = React.useState<PeriodMode>("month");
  const [anchorDate, setAnchorDate] = React.useState<string>(todayDate);
  const [memberFilter, setMemberFilter] = React.useState<MemberFilterValue>("all");
  const [remoteCache, setRemoteCache] = React.useState<
    Record<string, AnalyticsPeriodApiPayload>
  >({});

  const isMultiMemberHousehold = workspace.householdMembers.length > 1;
  const filteredTransactions = React.useMemo(
    () =>
      filterTransactionsByMember(activeTransactions, {
        viewerUserId: userId,
        memberFilter,
      }),
    [activeTransactions, userId, memberFilter]
  );
  const effectiveSummaryCache = isMultiMemberHousehold ? null : activeSummaries;

  const cacheKey = `${periodMode}:${anchorDate}:${weekStartDay}:${memberFilter}`;
  const viewModel = React.useMemo(
    () =>
      buildPeriodViewModel({
        mode: periodMode,
        anchorDate,
        todayDate,
        weekStartDay,
        currency,
        locale,
        uncategorizedLabel: t("categories.others"),
        summaryCache: effectiveSummaryCache,
        transactions: filteredTransactions,
        categories: activeCategories,
        pendingTransactionCount: workspace.pendingTransactionCount,
      }),
    [
      periodMode,
      anchorDate,
      todayDate,
      weekStartDay,
      currency,
      locale,
      t,
      effectiveSummaryCache,
      filteredTransactions,
      activeCategories,
      workspace.pendingTransactionCount,
    ]
  );

  // Fetch exact Day timeline, out-of-cache SQL periods, or household member periods when online
  React.useEffect(() => {
    const needsDayTimeline =
      periodMode === "day" &&
      isOnline &&
      workspace.pendingTransactionCount === 0 &&
      !remoteCache[cacheKey];
    const needsOutOfWindowFetch =
      !viewModel.usesServerSummary &&
      Boolean(effectiveSummaryCache) &&
      isOnline &&
      workspace.pendingTransactionCount === 0 &&
      !remoteCache[cacheKey];
    const needsHouseholdMemberFetch =
      isMultiMemberHousehold &&
      isOnline &&
      workspace.pendingTransactionCount === 0 &&
      !remoteCache[cacheKey];

    if (!needsDayTimeline && !needsOutOfWindowFetch && !needsHouseholdMemberFetch) {
      return;
    }
    if (typeof fetch === "undefined") return;

    let active = true;
    const sp = new URLSearchParams({
      mode: periodMode,
      anchor: anchorDate,
      memberId: memberFilter,
    });
    void fetch(`/api/analytics?${sp.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: AnalyticsPeriodApiPayload | null) => {
        if (!active || !body || !body.summary) return;
        setRemoteCache((prev) => ({ ...prev, [cacheKey]: body }));
      })
      .catch(() => {
        // Offline / fallback cleanly
      });

    return () => {
      active = false;
    };
  }, [
    periodMode,
    anchorDate,
    memberFilter,
    isMultiMemberHousehold,
    isOnline,
    workspace.pendingTransactionCount,
    remoteCache,
    cacheKey,
    viewModel.usesServerSummary,
    effectiveSummaryCache,
  ]);

  const remoteOverride =
    workspace.pendingTransactionCount === 0 ? remoteCache[cacheKey] : undefined;

  const totals = React.useMemo(() => {
    if (!remoteOverride?.summary) return viewModel.totals;
    const s = remoteOverride.summary;
    const inc = parseDecimalMoneyToMinor(s.totalIn, currency);
    const exp = parseDecimalMoneyToMinor(s.totalOut, currency);
    return {
      count: s.count,
      incomeMinor: inc,
      expenseMinor: exp,
      netMinor: inc - exp,
      income: s.totalIn,
      expense: s.totalOut,
      net: s.balance,
    };
  }, [remoteOverride, viewModel.totals, currency]);

  const prevTotals = React.useMemo(() => {
    if (!remoteOverride?.prevSummary) return viewModel.prevTotals;
    const p = remoteOverride.prevSummary;
    const inc = parseDecimalMoneyToMinor(p.totalIn, currency);
    const exp = parseDecimalMoneyToMinor(p.totalOut, currency);
    return {
      count: p.count,
      incomeMinor: inc,
      expenseMinor: exp,
      netMinor: inc - exp,
      income: p.totalIn,
      expense: p.totalOut,
      net: p.balance,
    };
  }, [remoteOverride, viewModel.prevTotals, currency]);

  const comparison = computeMonthOverMonthChange(totals.netMinor, prevTotals.netMinor);
  const savingsRate = computeSavingsRate(totals.netMinor, totals.incomeMinor);
  const changedIncome = useChangedHighlight(totals.income, !isLoading);
  const changedExpense = useChangedHighlight(totals.expense, !isLoading);
  const changedNet = useChangedHighlight(totals.net, !isLoading);

  const categorySpend = React.useMemo(() => {
    if (!remoteOverride?.summary) return viewModel.categorySpend;
    return buildCategorySpendFromBuckets({
      buckets: remoteOverride.summary.categoryTotals,
      categories: activeCategories,
      currency,
      locale,
      uncategorizedLabel: t("categories.others"),
    });
  }, [remoteOverride, viewModel.categorySpend, activeCategories, currency, locale, t]);

  const needsWants = React.useMemo(() => {
    if (!remoteOverride?.summary) return viewModel.needsWants;
    const s = remoteOverride.summary;
    return buildNeedsWantsSplitFromTotals({
      needsMinor: parseDecimalMoneyToMinor(s.needsTotal, currency),
      wantsMinor: parseDecimalMoneyToMinor(s.wantsTotal, currency),
      untaggedMinor: parseDecimalMoneyToMinor(s.untaggedSpend, currency),
      currency,
    });
  }, [remoteOverride, viewModel.needsWants, currency]);

  const dailySeries: DailyInOutPoint[] = React.useMemo(() => {
    if (!remoteOverride?.summary) return viewModel.dailySeries;
    return buildDailyInOutSeries({
      startDate: viewModel.bounds.startDate,
      endDate: viewModel.bounds.endDate,
      dailySummaries: remoteOverride.dailyRows,
      currency,
      locale,
      shortWeekday: periodMode === "week",
    });
  }, [remoteOverride, viewModel, currency, locale, periodMode]);

  const sixMonthSeries: MonthlyBalancePoint[] = React.useMemo(() => {
    if (!remoteOverride?.monthlyRows) return viewModel.sixMonthSeries;
    return buildSixMonthSeriesFromMonthlySql({
      monthlySummaries: remoteOverride.monthlyRows,
      endMonthKey: viewModel.bounds.monthKey,
      currency,
      locale,
    });
  }, [remoteOverride, viewModel, currency, locale]);

  const monthComparisonRows = React.useMemo(() => {
    if (!remoteOverride?.monthlyRows) return viewModel.monthComparisonRows;
    const monthYearFmt = new Intl.DateTimeFormat(bcp47, {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    const prevBaseMonth = shiftMonthKey(viewModel.bounds.monthKey, -6);
    const prevBaseRow = remoteOverride.monthlyRows.find(
      (r) => r.month_key === prevBaseMonth
    );
    const prevBaseNet = prevBaseRow
      ? parseDecimalMoneyToMinor(prevBaseRow.balance, currency)
      : BigInt(0);

    return sixMonthSeries.map((pt, idx) => {
      const [y, m] = pt.monthKey.split("-").map(Number);
      const prevNet =
        idx === 0 ? prevBaseNet : (sixMonthSeries[idx - 1]?.netMinor ?? BigInt(0));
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
  }, [
    remoteOverride,
    viewModel.monthComparisonRows,
    viewModel.bounds.monthKey,
    bcp47,
    currency,
    sixMonthSeries,
  ]);

  const dayTimelineEntries = React.useMemo(() => {
    if (periodMode !== "day") return [];
    if (remoteOverride?.periodTransactions) {
      return [...remoteOverride.periodTransactions].sort((a, b) =>
        b.tx_at.localeCompare(a.tx_at)
      );
    }
    return filteredTransactions
      .filter(
        (tx) =>
          !tx.deleted_at &&
          tx.tx_date >= viewModel.bounds.startDate &&
          tx.tx_date <= viewModel.bounds.endDate
      )
      .sort((a, b) => b.tx_at.localeCompare(a.tx_at));
  }, [periodMode, remoteOverride, filteredTransactions, viewModel.bounds]);

  const categoryMap = React.useMemo(
    () => new Map(activeCategories.map((c) => [c.id, c])),
    [activeCategories]
  );

  const historyLink = `/history?startDate=${encodeURIComponent(
    viewModel.bounds.startDate
  )}&endDate=${encodeURIComponent(viewModel.bounds.endDate)}${
    memberFilter !== "all" ? `&memberId=${encodeURIComponent(memberFilter)}` : ""
  }`;

  const incomeVsExpenseBars = React.useMemo(
    () => [
      {
        label: t("add.income"),
        amountDecimal: totals.income,
        valueNumber: Number(totals.income),
        fill: "var(--chart-1)",
      },
      {
        label: t("add.expense"),
        amountDecimal: totals.expense,
        valueNumber: Number(totals.expense),
        fill: `url(#analytics-exp-pat-${uid})`,
      },
    ],
    [t, totals.income, totals.expense, uid]
  );

  const weekIncomeChange = computeMonthOverMonthChange(
    totals.incomeMinor,
    prevTotals.incomeMinor
  );
  const weekExpenseChange = computeMonthOverMonthChange(
    totals.expenseMinor,
    prevTotals.expenseMinor
  );

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={timezone}
      serverPalette={effectiveSettings?.palette ?? null}
      wideLayout
    >
      <div className="w-full min-w-0 space-y-5">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {t("analytics.title")}
            </h1>
            <p className="mt-0.5 break-words text-sm text-muted-foreground">
              {t("analytics.subtitle")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/reports"
              className="btn-brand-primary inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-xs font-semibold"
            >
              <span>{t("nav.reports")}</span>
            </Link>
            <Link
              href="/calendar"
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <span>{t("nav.calendar")}</span>
            </Link>
            <Link
              href={historyLink}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <span>{t("analytics.openMatchingHistory")}</span>
            </Link>
          </div>
        </div>

        {/* Shared Period Switcher + Household Member Filter */}
        <PeriodControls
          mode={periodMode}
          anchorDate={anchorDate}
          todayDate={todayDate}
          weekStartDay={weekStartDay}
          locale={locale}
          onModeChange={(next) => {
            setPeriodMode(next);
            triggerPeriodFade();
          }}
          onAnchorChange={(next) => {
            setAnchorDate(next);
            triggerPeriodFade();
          }}
        />
        {isMultiMemberHousehold && (
          <MemberFilterBar
            members={workspace.householdMembers}
            currentUserId={userId}
            value={memberFilter}
            onChange={setMemberFilter}
          />
        )}

        {/* Period Summary KPI Strip (exact parity with / and /history) */}
        <section
          key={`analytics-kpi-${periodMode}`}
          aria-label={t("analytics.kpiSummaryLabel")}
          data-testid="analytics-kpi-strip"
          className={cn(
            "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4",
            periodFading && "mm-period-fade"
          )}
        >
          <div
            style={{ "--stagger-index": 0 } as React.CSSProperties}
            data-changed={changedIncome ? "true" : "false"}
            className="card-soft-surface mm-change-glow mm-stagger w-full min-w-0 rounded-[18px] bg-card p-4"
          >
            <p className="break-words text-xs font-medium text-muted-foreground">
              {t("analytics.incomeLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-income tabular-nums">
              <RollingCurrency
                value={totals.income}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                ready={!isLoading}
              />
            </p>
          </div>

          <div
            style={{ "--stagger-index": 1 } as React.CSSProperties}
            data-changed={changedExpense ? "true" : "false"}
            className="card-soft-surface mm-change-glow mm-stagger w-full min-w-0 rounded-[18px] bg-card p-4"
          >
            <p className="break-words text-xs font-medium text-muted-foreground">
              {t("analytics.expenseLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-expense tabular-nums">
              <RollingCurrency
                value={totals.expense}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                ready={!isLoading}
              />
            </p>
          </div>

          <div
            style={{ "--stagger-index": 2 } as React.CSSProperties}
            data-changed={changedNet ? "true" : "false"}
            className="card-soft-surface mm-change-glow mm-stagger w-full min-w-0 rounded-[18px] bg-card p-4"
          >
            <div className="flex min-w-0 items-center justify-between gap-1">
              <p className="break-words text-xs font-medium text-muted-foreground">
                {t("analytics.balanceLabel")}
              </p>
              <TrendBadge
                change={comparison}
                screenReaderLabel={t("dashboard.noPrevMonth")}
              />
            </div>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              <RollingCurrency
                value={totals.net}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                ready={!isLoading}
              />
            </p>
          </div>

          <div
            style={{ "--stagger-index": 3 } as React.CSSProperties}
            className="card-soft-surface mm-stagger w-full min-w-0 rounded-[18px] bg-card p-4"
          >
            <p className="break-words text-xs font-medium text-muted-foreground">
              {t("analytics.savingsRateLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {savingsRate.available ? savingsRate.label : "-"}
            </p>
            <p className="mt-0.5 break-words text-[11px] text-muted-foreground">
              {t("analytics.entryCountLabel", { count: totals.count })}
            </p>
          </div>
        </section>

        {/* MODE 1: DAY ANALYTICS */}
        {periodMode === "day" && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
            <div className="w-full min-w-0 md:col-span-1 lg:col-span-5">
              <MonthlySpendCard
                loading={isLoading}
                error={workspace.error}
                titleOverride={t("analytics.dayCategoryTitle")}
                totalDecimal={categorySpend.totalDecimal}
                slices={categorySpend.slices}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                onRetry={() => void workspace.reload()}
                onAddTransaction={() => openQuickAddSheet()}
              />
            </div>

            <div className="w-full min-w-0 md:col-span-1 lg:col-span-7">
              <WidgetCard
                title={t("analytics.dayTimelineTitle")}
                className="min-h-[260px]"
              >
                {isLoading ? (
                  <WidgetSkeleton rows={4} />
                ) : workspace.error ? (
                  <WidgetError
                    message={t("dashboard.loadErrorBody")}
                    retryLabel={t("common.retry")}
                    onRetry={() => void workspace.reload()}
                  />
                ) : dayTimelineEntries.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center">
                    <p className="text-xs text-muted-foreground">
                      {t("analytics.dayTimelineEmpty")}
                    </p>
                    <button
                      type="button"
                      onClick={() => openQuickAddSheet()}
                      className="btn-brand-primary mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-xl px-4 text-xs font-semibold"
                    >
                      {t("dashboard.addTransactionCta")}
                    </button>
                  </div>
                ) : (
                  <ol
                    data-testid="analytics-day-timeline"
                    className="relative space-y-2.5 before:absolute before:bottom-3 before:left-5 before:top-3 before:w-px before:bg-border"
                  >
                    {dayTimelineEntries.map((tx, idx) => {
                      const cat = tx.category_id
                        ? categoryMap.get(tx.category_id)
                        : undefined;
                      const catLabel = cat
                        ? resolveCategoryLabel(cat, locale)
                        : t("categories.others");
                      const isIncome = tx.type === "income";
                      const isGoalTransfer = tx.type === "goal_transfer";
                      const timeLabel = formatDateInTimezone(
                        tx.tx_at,
                        timezone,
                        bcp47,
                        { hour: "numeric", minute: "2-digit" }
                      );

                      return (
                        <li
                          key={tx.id}
                          style={
                            idx < 8
                              ? ({ "--stagger-index": idx } as React.CSSProperties)
                              : undefined
                          }
                          className={cn(
                            "relative flex items-center justify-between gap-3 pl-11",
                            idx < 8 && "mm-stagger"
                          )}
                        >
                          <span
                            className={cn(
                              "absolute left-3 flex size-4 items-center justify-center rounded-full ring-2 ring-card",
                              isIncome
                                ? "bg-income text-white"
                                : isGoalTransfer
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-expense text-white"
                            )}
                            aria-hidden="true"
                          >
                            {isIncome ? (
                              <ArrowUpRight className="size-2.5" />
                            ) : isGoalTransfer ? (
                              <ArrowRightLeft className="size-2.5" />
                            ) : (
                              <ArrowDownRight className="size-2.5" />
                            )}
                          </span>

                          <div className="min-w-0 flex-1 rounded-2xl border border-border bg-background/70 px-3.5 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <CategoryIcon
                                  name={cat?.icon ?? "circle-ellipsis"}
                                  className="size-4 shrink-0 text-primary"
                                />
                                <span className="truncate text-sm font-semibold text-foreground">
                                  {tx.item?.trim() || catLabel}
                                </span>
                              </div>
                              <span
                                className={cn(
                                  "font-mono text-sm font-bold tabular-nums",
                                  isIncome
                                    ? "text-income"
                                    : isGoalTransfer
                                      ? "text-primary"
                                      : "text-expense"
                                )}
                              >
                                {isIncome ? "+" : isGoalTransfer ? "" : "-"}
                                {formatCurrency(String(tx.amount), {
                                  currency: tx.currency || currency,
                                  numberFormat,
                                  locale,
                                })}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Clock className="size-3" aria-hidden="true" />
                                {timeLabel}
                              </span>
                              <span>·</span>
                              <span>{catLabel}</span>
                              {tx.need_want && (
                                <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                                  {t(`add.${tx.need_want}`)}
                                </span>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </WidgetCard>
            </div>
          </div>
        )}

        {/* MODE 2: WEEK ANALYTICS */}
        {periodMode === "week" && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
            <div className="w-full min-w-0 md:col-span-1 lg:col-span-8">
              <WidgetCard
                title={t("analytics.weekDailyBarsTitle")}
                subtitle={t("analytics.weekStartNote", {
                  day: t(`common.weekdays.${weekStartDay}`),
                })}
                className="min-h-[300px]"
              >
                {isLoading ? (
                  <WidgetSkeleton rows={4} />
                ) : (
                  <div
                    role="img"
                    aria-label={t("analytics.weekDailyBarsTitle")}
                    className="h-64 min-h-[256px] w-full min-w-0"
                  >
                    <ResponsiveContainer
                      width="100%"
                      height={256}
                      minWidth={0}
                      initialDimension={{ width: 320, height: 256 }}
                    >
                      <BarChart
                        data={dailySeries}
                        margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                      >
                        <defs>
                          <pattern
                            id={`week-exp-pat-${uid}`}
                            width="8"
                            height="8"
                            patternUnits="userSpaceOnUse"
                            patternTransform="rotate(45)"
                          >
                            <rect width="8" height="8" fill="var(--chart-5)" />
                            <line
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="8"
                              stroke="var(--card)"
                              strokeOpacity="0.4"
                              strokeWidth="2"
                            />
                          </pattern>
                        </defs>
                        <CartesianGrid
                          stroke="var(--border)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="dayLabel"
                          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const pt = payload[0]?.payload as
                              DailyInOutPoint | undefined;
                            if (!pt) return null;
                            return (
                              <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-md">
                                <p className="font-semibold text-foreground">
                                  {pt.dayLabel}
                                </p>
                                <p className="font-mono text-income">
                                  {t("add.income")}:{" "}
                                  {formatCurrency(pt.incomeDecimal, {
                                    currency,
                                    numberFormat,
                                    locale,
                                  })}
                                </p>
                                <p className="font-mono text-expense">
                                  {t("add.expense")}:{" "}
                                  {formatCurrency(pt.expenseDecimal, {
                                    currency,
                                    numberFormat,
                                    locale,
                                  })}
                                </p>
                              </div>
                            );
                          }}
                        />
                        <Legend />
                        <Bar
                          name={t("add.income")}
                          dataKey="incomeNumber"
                          fill="var(--chart-1)"
                          radius={[6, 6, 0, 0]}
                        />
                        <Bar
                          name={t("add.expense")}
                          dataKey="expenseNumber"
                          fill={`url(#week-exp-pat-${uid})`}
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                    <table className="sr-only">
                      <caption>{t("analytics.weekDailyBarsTitle")}</caption>
                      <tbody>
                        {dailySeries.map((pt) => (
                          <tr key={pt.date}>
                            <th>{pt.dayLabel}</th>
                            <td>
                              {pt.incomeDecimal} / {pt.expenseDecimal}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </WidgetCard>
            </div>

            <div className="w-full min-w-0 md:col-span-1 lg:col-span-4">
              <WidgetCard
                title={t("analytics.weekComparisonTitle")}
                className="min-h-[300px]"
              >
                <div className="space-y-3 text-xs">
                  <div className="rounded-2xl border border-border bg-background/60 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">
                        {t("analytics.incomeLabel")}
                      </span>
                      <MomArrowCell change={weekIncomeChange} />
                    </div>
                    <p className="mt-1 font-display text-base font-bold text-foreground tabular-nums">
                      {formatCurrency(totals.income, {
                        currency,
                        numberFormat,
                        locale,
                      })}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("analytics.previousWeekValue", {
                        amount: formatCurrency(prevTotals.income, {
                          currency,
                          numberFormat,
                          locale,
                        }),
                      })}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-border bg-background/60 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">
                        {t("analytics.expenseLabel")}
                      </span>
                      <MomArrowCell change={weekExpenseChange} />
                    </div>
                    <p className="mt-1 font-display text-base font-bold text-foreground tabular-nums">
                      {formatCurrency(totals.expense, {
                        currency,
                        numberFormat,
                        locale,
                      })}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("analytics.previousWeekValue", {
                        amount: formatCurrency(prevTotals.expense, {
                          currency,
                          numberFormat,
                          locale,
                        }),
                      })}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-border bg-background/60 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">
                        {t("analytics.balanceLabel")}
                      </span>
                      <MomArrowCell change={comparison} />
                    </div>
                    <p className="mt-1 font-display text-base font-bold text-foreground tabular-nums">
                      {formatCurrency(totals.net, {
                        currency,
                        numberFormat,
                        locale,
                      })}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("analytics.previousWeekValue", {
                        amount: formatCurrency(prevTotals.net, {
                          currency,
                          numberFormat,
                          locale,
                        }),
                      })}
                    </p>
                  </div>
                </div>
              </WidgetCard>
            </div>
          </div>
        )}

        {/* MODE 3: MONTH ANALYTICS */}
        {periodMode === "month" && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
            <div className="w-full min-w-0 md:col-span-1 lg:col-span-7">
              <WidgetCard
                title={t("analytics.monthDailyBarsTitle")}
                className="min-h-[300px]"
              >
                {isLoading ? (
                  <WidgetSkeleton rows={4} />
                ) : totals.count === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center">
                    <p className="text-xs text-muted-foreground">
                      {t("analytics.monthEmptyBody")}
                    </p>
                    <button
                      type="button"
                      onClick={() => openQuickAddSheet()}
                      className="btn-brand-primary mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-xl px-4 text-xs font-semibold"
                    >
                      {t("dashboard.addTransactionCta")}
                    </button>
                  </div>
                ) : (
                  <div
                    role="img"
                    aria-label={t("analytics.monthDailyBarsTitle")}
                    className="h-64 min-h-[256px] w-full min-w-0"
                  >
                    <ResponsiveContainer
                      width="100%"
                      height={256}
                      minWidth={0}
                      initialDimension={{ width: 320, height: 256 }}
                    >
                      <BarChart
                        data={dailySeries}
                        margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                      >
                        <defs>
                          <pattern
                            id={`month-exp-pat-${uid}`}
                            width="8"
                            height="8"
                            patternUnits="userSpaceOnUse"
                            patternTransform="rotate(45)"
                          >
                            <rect width="8" height="8" fill="var(--chart-5)" />
                            <line
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="8"
                              stroke="var(--card)"
                              strokeOpacity="0.4"
                              strokeWidth="2"
                            />
                          </pattern>
                        </defs>
                        <CartesianGrid
                          stroke="var(--border)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="dayLabel"
                          minTickGap={18}
                          tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const pt = payload[0]?.payload as
                              DailyInOutPoint | undefined;
                            if (!pt) return null;
                            return (
                              <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-md">
                                <p className="font-semibold text-foreground">
                                  {pt.dayLabel}
                                </p>
                                <p className="font-mono text-income">
                                  {t("add.income")}:{" "}
                                  {formatCurrency(pt.incomeDecimal, {
                                    currency,
                                    numberFormat,
                                    locale,
                                  })}
                                </p>
                                <p className="font-mono text-expense">
                                  {t("add.expense")}:{" "}
                                  {formatCurrency(pt.expenseDecimal, {
                                    currency,
                                    numberFormat,
                                    locale,
                                  })}
                                </p>
                              </div>
                            );
                          }}
                        />
                        <Legend />
                        <Bar
                          name={t("add.income")}
                          dataKey="incomeNumber"
                          fill="var(--chart-1)"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          name={t("add.expense")}
                          dataKey="expenseNumber"
                          fill={`url(#month-exp-pat-${uid})`}
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </WidgetCard>
            </div>

            <div className="w-full min-w-0 md:col-span-1 lg:col-span-5">
              <WidgetCard
                title={t("analytics.incomeVsExpenseTitle")}
                className="min-h-[300px]"
              >
                {isLoading ? (
                  <WidgetSkeleton rows={4} />
                ) : (
                  <div
                    role="img"
                    aria-label={t("analytics.incomeVsExpenseTitle")}
                    className="h-64 min-h-[256px] w-full min-w-0"
                  >
                    <ResponsiveContainer
                      width="100%"
                      height={256}
                      minWidth={0}
                      initialDimension={{ width: 320, height: 256 }}
                    >
                      <BarChart
                        data={incomeVsExpenseBars}
                        margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                      >
                        <defs>
                          <pattern
                            id={`analytics-exp-pat-${uid}`}
                            width="8"
                            height="8"
                            patternUnits="userSpaceOnUse"
                            patternTransform="rotate(45)"
                          >
                            <rect width="8" height="8" fill="var(--chart-5)" />
                            <line
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="8"
                              stroke="var(--card)"
                              strokeOpacity="0.4"
                              strokeWidth="2"
                            />
                          </pattern>
                        </defs>
                        <CartesianGrid
                          stroke="var(--border)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const item = payload[0]?.payload as
                              { label: string; amountDecimal: string } | undefined;
                            if (!item) return null;
                            return (
                              <div className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs shadow-md">
                                <p className="font-semibold">{item.label}</p>
                                <p className="font-mono font-semibold text-primary">
                                  {formatCurrency(item.amountDecimal, {
                                    currency,
                                    numberFormat,
                                    locale,
                                  })}
                                </p>
                              </div>
                            );
                          }}
                        />
                        <Bar
                          dataKey="valueNumber"
                          radius={[8, 8, 0, 0]}
                          maxBarSize={72}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </WidgetCard>
            </div>
          </div>
        )}

        {/* Shared Period Category Pie & Needs vs Wants Split */}
        {periodMode !== "day" && (
          <ScrollSnapCarousel
            ariaLabel={t("analytics.categoryBreakdownTitle")}
            trackTestId="analytics-charts-carousel"
            desktopBreakpoint="md"
            desktopGridClassName="md:grid md:grid-cols-2 md:gap-5 md:overflow-visible md:pb-0"
            slideClassName="w-[86%] shrink-0 snap-start md:w-auto"
            itemLabels={[
              t("analytics.categoryBreakdownTitle"),
              t("analytics.needsWantsTitle"),
            ]}
            items={[
              <MonthlySpendCard
                key="cat-breakdown"
                loading={isLoading}
                error={workspace.error}
                titleOverride={t("analytics.categoryBreakdownTitle")}
                totalDecimal={categorySpend.totalDecimal}
                slices={categorySpend.slices}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                onRetry={() => void workspace.reload()}
                onAddTransaction={() => openQuickAddSheet()}
              />,
              <NeedsWantsCard
                key="needs-wants"
                loading={isLoading}
                error={workspace.error}
                split={needsWants}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                onRetry={() => void workspace.reload()}
                onAddTransaction={() => openQuickAddSheet()}
              />,
            ]}
          />
        )}

        {periodMode === "day" && (
          <div className="w-full min-w-0">
            <NeedsWantsCard
              loading={isLoading}
              error={workspace.error}
              split={needsWants}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              onRetry={() => void workspace.reload()}
              onAddTransaction={() => openQuickAddSheet()}
            />
          </div>
        )}

        {/* 6-Month In, Out & Balance Trend + Month-vs-Month Comparison Table */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
          <div className="w-full min-w-0 md:col-span-1 lg:col-span-6">
            <WidgetCard
              title={t("analytics.sixMonthTrendTitle")}
              className="min-h-[300px]"
            >
              {isLoading ? (
                <WidgetSkeleton rows={4} />
              ) : (
                <div
                  role="img"
                  aria-label={t("analytics.sixMonthTrendTitle")}
                  className="h-64 min-h-[256px] w-full min-w-0"
                >
                  <ResponsiveContainer
                    width="100%"
                    height={256}
                    minWidth={0}
                    initialDimension={{ width: 320, height: 256 }}
                  >
                    <ComposedChart
                      data={sixMonthSeries.map((p) => ({
                        ...p,
                        incomeNum: Number(p.incomeDecimal),
                        expenseNum: Number(p.expenseDecimal),
                      }))}
                      margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                    >
                      <defs>
                        <pattern
                          id={`trend-exp-pat-${uid}`}
                          width="8"
                          height="8"
                          patternUnits="userSpaceOnUse"
                          patternTransform="rotate(45)"
                        >
                          <rect width="8" height="8" fill="var(--chart-5)" />
                          <line
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="8"
                            stroke="var(--card)"
                            strokeOpacity="0.4"
                            strokeWidth="2"
                          />
                        </pattern>
                      </defs>
                      <CartesianGrid
                        stroke="var(--border)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const pt = payload[0]?.payload as
                            MonthlyBalancePoint | undefined;
                          if (!pt) return null;
                          return (
                            <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-md">
                              <p className="font-semibold text-foreground">
                                {pt.label}
                              </p>
                              <p className="font-mono text-income">
                                {t("add.income")}:{" "}
                                {formatCurrency(pt.incomeDecimal, {
                                  currency,
                                  numberFormat,
                                  locale,
                                })}
                              </p>
                              <p className="font-mono text-expense">
                                {t("add.expense")}:{" "}
                                {formatCurrency(pt.expenseDecimal, {
                                  currency,
                                  numberFormat,
                                  locale,
                                })}
                              </p>
                              <p className="font-mono font-semibold text-primary">
                                {t("analytics.balanceLabel")}:{" "}
                                {formatCurrency(pt.netDecimal, {
                                  currency,
                                  numberFormat,
                                  locale,
                                })}
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Legend />
                      <Bar
                        name={t("add.income")}
                        dataKey="incomeNum"
                        fill="var(--chart-1)"
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        name={t("add.expense")}
                        dataKey="expenseNum"
                        fill={`url(#trend-exp-pat-${uid})`}
                        radius={[4, 4, 0, 0]}
                      />
                      <Line
                        type="monotone"
                        name={t("analytics.balanceLabel")}
                        dataKey="valueNumber"
                        stroke="var(--chart-2)"
                        strokeWidth={2.5}
                        dot={{ r: 3.5 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </WidgetCard>
          </div>

          <div className="w-full min-w-0 md:col-span-1 lg:col-span-6">
            <WidgetCard
              title={t("analytics.monthComparisonTableTitle")}
              className="min-h-[300px] overflow-hidden"
            >
              {isLoading ? (
                <WidgetSkeleton rows={4} />
              ) : (
                <div
                  data-testid="month-comparison-scroll"
                  className="w-full max-w-full overflow-x-auto pb-1"
                >
                  <table
                    data-testid="month-comparison-table"
                    className="w-full min-w-[440px] border-collapse text-left text-xs"
                  >
                    <thead>
                      <tr className="border-b border-border text-[11px] font-semibold text-muted-foreground">
                        <th className="whitespace-nowrap py-2 pr-3">
                          {t("analytics.tableMonth")}
                        </th>
                        <th className="whitespace-nowrap px-2 py-2 text-right">
                          {t("analytics.incomeLabel")}
                        </th>
                        <th className="whitespace-nowrap px-2 py-2 text-right">
                          {t("analytics.expenseLabel")}
                        </th>
                        <th className="whitespace-nowrap px-2 py-2 text-right">
                          {t("analytics.balanceLabel")}
                        </th>
                        <th className="whitespace-nowrap py-2 pl-2 text-right">
                          {t("analytics.tableChange")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {monthComparisonRows.map((row) => (
                        <tr key={row.monthKey}>
                          <td className="whitespace-nowrap py-2.5 pr-3 font-medium text-foreground">
                            {row.label}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono text-income tabular-nums">
                            {formatCurrency(row.incomeDecimal, {
                              currency,
                              numberFormat,
                              locale,
                            })}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono text-expense tabular-nums">
                            {formatCurrency(row.expenseDecimal, {
                              currency,
                              numberFormat,
                              locale,
                            })}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono font-semibold text-foreground tabular-nums">
                            {formatCurrency(row.netDecimal, {
                              currency,
                              numberFormat,
                              locale,
                            })}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pl-2 text-right">
                            <MomArrowCell change={row.momChange} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </WidgetCard>
          </div>
        </div>
      </div>

      <FloatingAddButton open={sheetOpen} onClick={openQuickAddSheet} />

      {sheetMounted && (
        <LazyQuickAddSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          originRect={sheetOriginRect}
          triggerRef={sheetTriggerRef}
          userId={userId}
          settings={effectiveSettings}
          categories={activeCategories}
          shortcuts={activeShortcuts}
          transactions={activeTransactions}
          hasHousehold={hasHousehold}
          initialDate={todayDate}
          onTransactionSaved={(saved) => {
            workspace.setTransactions((prev) => [
              saved,
              ...prev.filter((row) => row.id !== saved.id),
            ]);
            setRemoteCache({});
            if (isOnline) {
              void workspace.reload();
            }
          }}
          onTransactionRemoved={(id) => {
            workspace.setTransactions((prev) => prev.filter((row) => row.id !== id));
            setRemoteCache({});
            if (isOnline) {
              void workspace.reload();
            }
          }}
          onShortcutCreated={(shortcut) =>
            workspace.setShortcuts((prev) => [...prev, shortcut])
          }
          onShortcutDeleted={(id) =>
            workspace.setShortcuts((prev) => prev.filter((row) => row.id !== id))
          }
        />
      )}
    </AppShell>
  );
}
