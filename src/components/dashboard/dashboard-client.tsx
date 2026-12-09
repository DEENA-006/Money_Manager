"use client";

import * as React from "react";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import {
  buildCategorySpendFromBuckets,
  buildDailyInOutSeries,
  buildNeedsWantsSplitFromTotals,
  buildPeriodViewModel,
  buildSixMonthSeriesFromMonthlySql,
  computeMonthOverMonthChange,
  computePeriodTotals,
  computeSavingsRate,
  deriveDisplayNameAndInitials,
  filterTransactionsByMember,
  getGreetingBucketForTimezone,
  getRecentTransactions,
  type MemberFilterValue,
  type PeriodMode,
  type WeekStartDay,
} from "@/lib/dashboard/aggregations";
import { parseDecimalMoneyToMinor, subtractMinor } from "@/lib/money/amount";
import {
  computeBudgetProgressList,
  computeMonthlyExpenseByCategory,
} from "@/lib/decisions/budgets";
import { computeEmergencyFundCoverage } from "@/lib/decisions/goals";
import { buildDecisionInsights, computeMonthForecast } from "@/lib/decisions/forecast";
import type { Phase4WorkspaceBundle } from "@/lib/decisions/types";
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
import { AppShell } from "@/components/layout/app-shell";
import { useI18n } from "@/components/providers/i18n-provider";
import { HeroBanner } from "@/components/dashboard/hero-banner";
import { QuickActionsGrid } from "@/components/dashboard/quick-actions-grid";
import { PeriodControls } from "@/components/analytics/period-controls";
import { MemberFilterBar } from "@/components/household/member-filter-bar";
import { NeedsWantsCard } from "@/components/analytics/needs-wants-card";
import { TotalBalanceCard } from "@/components/dashboard/total-balance-card";
import { MonthlyBudgetCard } from "@/components/dashboard/monthly-budget-card";
import { DecisionPanelCard } from "@/components/dashboard/decision-panel-card";
import { MonthlySpendCard } from "@/components/dashboard/monthly-spend-card";
import { ProfitOverviewCard } from "@/components/dashboard/profit-overview-card";
import { RecentTransactionsCard } from "@/components/dashboard/recent-transactions-card";
import { FloatingAddButton } from "@/components/transactions/floating-add-button";
import { LazyQuickAddSheet } from "@/components/transactions/lazy-overlays";

export interface DashboardClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  hasHousehold: boolean;
  initialSettings: LocalSettings | null;
  initialTransactions?: LocalTransaction[];
  initialCategories?: LocalCategory[];
  initialShortcuts?: LocalShortcut[];
  initialSummaries?: LocalSummaryCache | null;
  initialDecisions?: Phase4WorkspaceBundle;
}

export function DashboardClient({
  userId,
  userEmail,
  displayName = null,
  hasHousehold,
  initialSettings,
  initialTransactions = [],
  initialCategories = [],
  initialShortcuts = [],
  initialSummaries = null,
  initialDecisions,
}: DashboardClientProps) {
  const { locale, t } = useI18n();
  const { isOnline } = useSync();
  const workspace = useWorkspaceData(
    userId,
    initialSettings,
    initialSummaries,
    initialDecisions
  );
  const [sheetOpen, setSheetOpen] = React.useState(false);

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

  const nowDate = React.useMemo(() => new Date(), []);
  const todayDate = React.useMemo(
    () => getLocalDateKeyInTimezone(nowDate, timezone),
    [nowDate, timezone]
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
  const memberNameById = React.useMemo(
    () =>
      new Map(
        workspace.householdMembers.map((m) => [
          m.user_id,
          m.display_name || m.email?.split("@")[0] || t("household.memberRole"),
        ])
      ),
    [workspace.householdMembers, t]
  );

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

  // Fetch exact SQL analytics on demand if user navigates outside preloaded summary cache
  // or switches household member filter while online
  React.useEffect(() => {
    const needsHouseholdRemote = isMultiMemberHousehold;
    const needsOutOfWindowRemote =
      !viewModel.usesServerSummary && Boolean(effectiveSummaryCache);
    if (
      !isOnline ||
      (!needsHouseholdRemote && !needsOutOfWindowRemote) ||
      workspace.pendingTransactionCount > 0 ||
      remoteCache[cacheKey] ||
      typeof fetch === "undefined"
    ) {
      return;
    }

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
        // Offline / transient network issue; keep local viewModel fallback
      });

    return () => {
      active = false;
    };
  }, [
    isOnline,
    isMultiMemberHousehold,
    viewModel.usesServerSummary,
    effectiveSummaryCache,
    workspace.pendingTransactionCount,
    remoteCache,
    cacheKey,
    periodMode,
    anchorDate,
    memberFilter,
  ]);

  const remoteOverride =
    workspace.pendingTransactionCount === 0 ? remoteCache[cacheKey] : undefined;

  const effectiveSummary = React.useMemo(() => {
    if (!remoteOverride?.summary) return null;
    const s = remoteOverride.summary;
    const incomeMinor = parseDecimalMoneyToMinor(s.totalIn, currency);
    const expenseMinor = parseDecimalMoneyToMinor(s.totalOut, currency);
    const netMinor = incomeMinor - expenseMinor;
    const prevNetMinor = remoteOverride.prevSummary
      ? parseDecimalMoneyToMinor(remoteOverride.prevSummary.balance, currency)
      : BigInt(0);

    return {
      count: s.count,
      netDecimal: s.balance,
      comparison: computeMonthOverMonthChange(netMinor, prevNetMinor),
      savingsRate: computeSavingsRate(netMinor, incomeMinor),
      categorySpend: buildCategorySpendFromBuckets({
        buckets: s.categoryTotals,
        categories: activeCategories,
        currency,
        locale,
        uncategorizedLabel: t("categories.others"),
      }),
      needsWants: buildNeedsWantsSplitFromTotals({
        needsMinor: parseDecimalMoneyToMinor(s.needsTotal, currency),
        wantsMinor: parseDecimalMoneyToMinor(s.wantsTotal, currency),
        untaggedMinor: parseDecimalMoneyToMinor(s.untaggedSpend, currency),
        currency,
      }),
      dailySeries: buildDailyInOutSeries({
        startDate: viewModel.bounds.startDate,
        endDate: viewModel.bounds.endDate,
        dailySummaries: remoteOverride.dailyRows,
        currency,
        locale,
        shortWeekday: periodMode === "week",
      }),
      sixMonthSeries: buildSixMonthSeriesFromMonthlySql({
        monthlySummaries: remoteOverride.monthlyRows,
        endMonthKey: viewModel.bounds.monthKey,
        currency,
        locale,
      }),
      transactions: remoteOverride.periodTransactions,
    };
  }, [
    remoteOverride,
    currency,
    activeCategories,
    locale,
    t,
    viewModel.bounds,
    periodMode,
  ]);

  const activeCount = effectiveSummary?.count ?? viewModel.totals.count;
  const activeNetDecimal = effectiveSummary?.netDecimal ?? viewModel.totals.net;
  const activeComparison = effectiveSummary?.comparison ?? viewModel.comparison;
  const activeSavingsRate = effectiveSummary?.savingsRate ?? viewModel.savingsRate;
  const activeCategorySpend =
    effectiveSummary?.categorySpend ?? viewModel.categorySpend;
  const activeNeedsWants = effectiveSummary?.needsWants ?? viewModel.needsWants;
  const activeDailySeries = effectiveSummary?.dailySeries ?? viewModel.dailySeries;
  const activeSixMonthSeries =
    effectiveSummary?.sixMonthSeries ?? viewModel.sixMonthSeries;

  const periodRecentTransactions = React.useMemo(() => {
    if (effectiveSummary?.transactions) {
      return effectiveSummary.transactions.slice(0, 4);
    }
    const matching = filteredTransactions.filter(
      (tx) =>
        !tx.deleted_at &&
        tx.tx_date >= viewModel.bounds.startDate &&
        tx.tx_date <= viewModel.bounds.endDate
    );
    return getRecentTransactions(matching, 4);
  }, [
    effectiveSummary,
    filteredTransactions,
    viewModel.bounds.startDate,
    viewModel.bounds.endDate,
  ]);

  const isCurrentPeriod =
    (periodMode === "day" && anchorDate === todayDate) ||
    (periodMode === "week" &&
      todayDate >= viewModel.bounds.startDate &&
      todayDate <= viewModel.bounds.endDate) ||
    (periodMode === "month" && viewModel.bounds.monthKey === todayDate.slice(0, 7));

  const balanceTitle =
    periodMode === "day"
      ? isCurrentPeriod
        ? t("dashboard.periodTitles.todayBalance")
        : t("dashboard.periodTitles.dayBalance")
      : periodMode === "week"
        ? isCurrentPeriod
          ? t("dashboard.periodTitles.thisWeekBalance")
          : t("dashboard.periodTitles.weekBalance")
        : isCurrentPeriod
          ? t("dashboard.totalBalanceTitle")
          : t("dashboard.periodTitles.monthBalance");

  const spendTitle =
    periodMode === "day"
      ? isCurrentPeriod
        ? t("dashboard.periodTitles.todaySpend")
        : t("dashboard.periodTitles.daySpend")
      : periodMode === "week"
        ? t("dashboard.periodTitles.weekSpend")
        : t("dashboard.monthlySpendTitle");

  const overviewTitle =
    periodMode === "day"
      ? t("dashboard.periodTitles.dayOverview")
      : periodMode === "week"
        ? t("dashboard.periodTitles.weekOverview")
        : t("dashboard.profitOverviewTitle");

  const txTitle =
    periodMode === "day"
      ? t("dashboard.periodTitles.dayTransactions")
      : periodMode === "week"
        ? t("dashboard.periodTitles.weekTransactions")
        : t("dashboard.transactionsTitle");

  const comparisonLabel =
    periodMode === "day"
      ? t("dashboard.vsYesterday")
      : periodMode === "week"
        ? t("dashboard.vsLastWeek")
        : t("dashboard.vsLastMonth");

  const categoryMap = React.useMemo(
    () => new Map(activeCategories.map((c) => [c.id, c])),
    [activeCategories]
  );

  const { name: resolvedName } = deriveDisplayNameAndInitials(displayName, userEmail);
  const greetingBucket = getGreetingBucketForTimezone(nowDate, timezone);

  const hasAnyTransactions =
    filteredTransactions.length > 0 ||
    (effectiveSummaryCache?.monthly.length ?? 0) > 0 ||
    activeCount > 0;

  const activeBudgets = React.useMemo(
    () =>
      workspace.budgets.length > 0 || !workspace.loading
        ? workspace.budgets
        : (initialDecisions?.budgets ?? []),
    [workspace.budgets, workspace.loading, initialDecisions]
  );
  const activeGoals = React.useMemo(
    () =>
      workspace.goals.length > 0 || !workspace.loading
        ? workspace.goals
        : (initialDecisions?.goals ?? []),
    [workspace.goals, workspace.loading, initialDecisions]
  );
  const activeLoans = React.useMemo(
    () =>
      workspace.loans.length > 0 || !workspace.loading
        ? workspace.loans
        : (initialDecisions?.loans ?? []),
    [workspace.loans, workspace.loading, initialDecisions]
  );
  const activeBills = React.useMemo(
    () =>
      workspace.billsDues.length > 0 || !workspace.loading
        ? workspace.billsDues
        : (initialDecisions?.billsDues ?? []),
    [workspace.billsDues, workspace.loading, initialDecisions]
  );
  const activePlanned = React.useMemo(
    () =>
      workspace.plannedExpenses.length > 0 || !workspace.loading
        ? workspace.plannedExpenses
        : (initialDecisions?.plannedExpenses ?? []),
    [workspace.plannedExpenses, workspace.loading, initialDecisions]
  );
  const [dismissedAlertKeys, setDismissedAlertKeys] = React.useState<string[]>([]);
  const activeUnusualAlerts = React.useMemo(() => {
    const source =
      workspace.unusualAlerts.length > 0 || !workspace.loading
        ? workspace.unusualAlerts
        : (initialDecisions?.unusualAlerts ?? []);
    if (dismissedAlertKeys.length === 0) return source;
    const blocked = new Set(dismissedAlertKeys);
    return source.filter((a) => !blocked.has(a.id) && !blocked.has(a.pattern_key));
  }, [
    workspace.unusualAlerts,
    workspace.loading,
    initialDecisions,
    dismissedAlertKeys,
  ]);

  const handleMarkUnusualAlertNormal = React.useCallback(
    async (alertId: string) => {
      const target = activeUnusualAlerts.find((a) => a.id === alertId);
      setDismissedAlertKeys((prev) => [
        ...prev,
        alertId,
        ...(target?.pattern_key ? [target.pattern_key] : []),
      ]);
      workspace.setUnusualAlerts((prev) =>
        prev.filter(
          (a) => a.id !== alertId && (!target || a.pattern_key !== target.pattern_key)
        )
      );
      try {
        await fetch("/api/alerts/unusual/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ alertId, action: "normal" }),
        });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("mm:notifications-refresh"));
        }
      } catch {
        // Optimistic dismissal kept cleanly
      }
    },
    [activeUnusualAlerts, workspace]
  );

  const currentMonthKey = todayDate.slice(0, 7);

  const monthExpenseSplit = React.useMemo(
    () =>
      computeMonthlyExpenseByCategory({
        transactions: filteredTransactions,
        categories: activeCategories,
        summaryCache: effectiveSummaryCache,
        monthKey: currentMonthKey,
        currency,
        pendingTransactionCount: workspace.pendingTransactionCount,
      }),
    [
      filteredTransactions,
      activeCategories,
      effectiveSummaryCache,
      currentMonthKey,
      currency,
      workspace.pendingTransactionCount,
    ]
  );

  const budgetProgress = React.useMemo(
    () =>
      computeBudgetProgressList({
        budgets: activeBudgets,
        categories: activeCategories,
        totalExpenseMinor: monthExpenseSplit.totalExpenseMinor,
        byCategory: monthExpenseSplit.byCategory,
        currency,
        locale,
        overallLabel: t("decisions.overallBudgetLabel"),
        uncategorizedLabel: t("categories.others"),
      }),
    [activeBudgets, activeCategories, monthExpenseSplit, currency, locale, t]
  );

  const currentMonthTotals = React.useMemo(() => {
    const cached =
      workspace.pendingTransactionCount === 0
        ? effectiveSummaryCache?.monthly.find((m) => m.month_key === currentMonthKey)
        : undefined;
    if (cached) {
      const incomeMinor = parseDecimalMoneyToMinor(String(cached.total_in), currency);
      const expenseMinor = parseDecimalMoneyToMinor(String(cached.total_out), currency);
      return {
        incomeMinor,
        expenseMinor,
        netMinor: subtractMinor(incomeMinor, expenseMinor),
      };
    }
    return computePeriodTotals({
      transactions: filteredTransactions,
      currency,
      filter: { monthKey: currentMonthKey },
    });
  }, [
    effectiveSummaryCache,
    filteredTransactions,
    currency,
    currentMonthKey,
    workspace.pendingTransactionCount,
  ]);

  const monthForecast = React.useMemo(
    () =>
      computeMonthForecast({
        todayDate,
        monthKey: currentMonthKey,
        actualIncomeMinor: currentMonthTotals.incomeMinor,
        actualExpenseMinor: currentMonthTotals.expenseMinor,
        recurringRules: workspace.recurringRules,
        billsDues: activeBills,
        loans: activeLoans,
        plannedExpenses: activePlanned,
        currency,
      }),
    [
      todayDate,
      currentMonthKey,
      currentMonthTotals,
      workspace.recurringRules,
      activeBills,
      activeLoans,
      activePlanned,
      currency,
    ]
  );

  const emergencyCoverage = React.useMemo(
    () =>
      computeEmergencyFundCoverage({
        goals: activeGoals,
        transactions: filteredTransactions,
        summaryCache: effectiveSummaryCache,
        todayDate,
        currency,
      }),
    [activeGoals, filteredTransactions, effectiveSummaryCache, todayDate, currency]
  );

  const leftoverAllocatableMinor = React.useMemo(() => {
    if (activeGoals.length === 0) return BigInt(0);
    let transferred = BigInt(0);
    for (const tx of filteredTransactions) {
      if (
        !tx.deleted_at &&
        tx.type === "goal_transfer" &&
        tx.tx_date.startsWith(`${currentMonthKey}-`)
      ) {
        transferred += parseDecimalMoneyToMinor(
          String(tx.amount),
          tx.currency || currency
        );
      }
    }
    return currentMonthTotals.netMinor > transferred
      ? subtractMinor(currentMonthTotals.netMinor, transferred)
      : BigInt(0);
  }, [
    activeGoals.length,
    filteredTransactions,
    currentMonthKey,
    currentMonthTotals.netMinor,
    currency,
  ]);

  const prevMonthExpenseMinor = React.useMemo(() => {
    const [yStr, mStr] = currentMonthKey.split("-");
    const y = Number(yStr);
    const m = Number(mStr);
    const prevKey = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    const cached =
      workspace.pendingTransactionCount === 0
        ? effectiveSummaryCache?.monthly.find((row) => row.month_key === prevKey)
        : undefined;
    if (cached) {
      return parseDecimalMoneyToMinor(String(cached.total_out), currency);
    }
    return computePeriodTotals({
      transactions: filteredTransactions,
      currency,
      filter: { monthKey: prevKey },
    }).expenseMinor;
  }, [
    effectiveSummaryCache,
    filteredTransactions,
    currency,
    currentMonthKey,
    workspace.pendingTransactionCount,
  ]);

  const decisionInsights = React.useMemo(
    () =>
      buildDecisionInsights({
        forecast: monthForecast,
        budgetProgress,
        emergencyCoverage,
        leftoverAllocatableMinor,
        categorySpend: activeCategorySpend,
        loans: activeLoans,
        billsDues: activeBills,
        plannedExpenses: activePlanned,
        todayDate,
        prevMonthExpenseMinor,
        currency,
        numberFormat,
        locale,
        t,
      }),
    [
      monthForecast,
      budgetProgress,
      emergencyCoverage,
      leftoverAllocatableMinor,
      activeCategorySpend,
      activeLoans,
      activeBills,
      activePlanned,
      todayDate,
      prevMonthExpenseMinor,
      currency,
      numberFormat,
      locale,
      t,
    ]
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
      <div className="flex flex-col gap-4 md:grid md:grid-cols-2 md:gap-5 lg:grid-cols-12">
        {/* Desktop Center Column (8 cols) */}
        <div className="contents lg:col-span-8 lg:flex lg:flex-col lg:gap-5">
          {/* 1. HERO BANNER */}
          <div className="order-1 md:col-span-2 lg:order-none">
            <HeroBanner
              displayName={resolvedName}
              greetingBucket={greetingBucket}
              onAddTransaction={() => setSheetOpen(true)}
            />
          </div>

          {/* 2. FOUR QUICK ACTIONS */}
          <div className="order-4 md:col-span-2 lg:order-none">
            <QuickActionsGrid onAddTransaction={() => setSheetOpen(true)} />
          </div>

          {/* 3. DAY | WEEK | MONTH PERIOD CONTROLS + HOUSEHOLD MEMBER FILTER */}
          <div className="order-2 space-y-2 md:col-span-2 lg:order-none">
            <PeriodControls
              mode={periodMode}
              anchorDate={anchorDate}
              todayDate={todayDate}
              weekStartDay={weekStartDay}
              locale={locale}
              onModeChange={setPeriodMode}
              onAnchorChange={setAnchorDate}
            />
            {isMultiMemberHousehold && (
              <MemberFilterBar
                members={workspace.householdMembers}
                currentUserId={userId}
                value={memberFilter}
                onChange={setMemberFilter}
              />
            )}
          </div>

          {/* Desktop Spend & Overview Cards */}
          <div className="contents lg:grid lg:grid-cols-2 lg:gap-5">
            <div className="order-5 flex flex-col lg:order-none">
              <MonthlySpendCard
                loading={isLoading}
                error={workspace.error}
                titleOverride={spendTitle}
                totalDecimal={activeCategorySpend.totalDecimal}
                slices={activeCategorySpend.slices}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                onRetry={() => void workspace.reload()}
                onAddTransaction={() => setSheetOpen(true)}
              />
            </div>

            <div className="order-7 flex flex-col lg:order-none">
              <ProfitOverviewCard
                loading={isLoading}
                error={workspace.error}
                titleOverride={overviewTitle}
                comparisonLabelOverride={comparisonLabel}
                hasMonthActivity={activeCount > 0}
                thisMonthNetDecimal={activeNetDecimal}
                momChange={activeComparison}
                series={activeDailySeries}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                onRetry={() => void workspace.reload()}
                onAddTransaction={() => setSheetOpen(true)}
              />
            </div>
          </div>

          {/* Needs vs Wants Split Card */}
          <div className="order-8 md:col-span-2 lg:order-none">
            <NeedsWantsCard
              loading={isLoading}
              error={workspace.error}
              split={activeNeedsWants}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              onRetry={() => void workspace.reload()}
              onAddTransaction={() => setSheetOpen(true)}
            />
          </div>

          {/* Decision Panel Card */}
          <div className="order-10 md:col-span-2 lg:order-none">
            <DecisionPanelCard
              loading={isLoading}
              error={workspace.error}
              insights={decisionInsights}
              unusualAlerts={activeUnusualAlerts}
              onMarkAlertNormal={handleMarkUnusualAlertNormal}
              onRetry={() => void workspace.reload()}
            />
          </div>
        </div>

        {/* Desktop Right Column (4 cols) */}
        <div className="contents lg:col-span-4 lg:flex lg:flex-col lg:gap-5">
          {/* TOTAL BALANCE (with Savings Rate when positive income exists) */}
          <div className="order-3 md:col-span-2 lg:order-none">
            <TotalBalanceCard
              loading={isLoading}
              error={workspace.error}
              titleOverride={balanceTitle}
              comparisonLabelOverride={comparisonLabel}
              hasAnyTransactions={hasAnyTransactions}
              thisMonthNetDecimal={activeNetDecimal}
              momChange={activeComparison}
              savingsRate={activeSavingsRate}
              series={activeSixMonthSeries}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              onRetry={() => void workspace.reload()}
              onAddTransaction={() => setSheetOpen(true)}
            />
          </div>

          {/* MONTHLY BUDGET */}
          <div className="order-9 lg:order-none">
            <MonthlyBudgetCard
              loading={isLoading}
              error={workspace.error}
              items={budgetProgress}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              onRetry={() => void workspace.reload()}
            />
          </div>

          {/* PERIOD / RECENT TRANSACTIONS */}
          <div className="order-6 flex flex-1 flex-col lg:order-none">
            <RecentTransactionsCard
              loading={isLoading}
              error={workspace.error}
              titleOverride={txTitle}
              transactions={periodRecentTransactions}
              categoryMap={categoryMap}
              timezone={timezone}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              currentUserId={userId}
              memberNameById={memberNameById}
              onRetry={() => void workspace.reload()}
              onAddTransaction={() => setSheetOpen(true)}
            />
          </div>
        </div>
      </div>

      <FloatingAddButton onClick={() => setSheetOpen(true)} />

      <LazyQuickAddSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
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
    </AppShell>
  );
}
