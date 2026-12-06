"use client";

import * as React from "react";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import {
  buildMonthlyCategorySpend,
  buildMonthlyCumulativeNetSeries,
  buildSixMonthBalanceSeries,
  computeMonthOverMonthChange,
  computePeriodTotals,
  deriveDisplayNameAndInitials,
  getGreetingBucketForTimezone,
  getRecentTransactions,
  shiftMonthKey,
} from "@/lib/dashboard/aggregations";
import type {
  LocalCategory,
  LocalSettings,
  LocalShortcut,
  LocalTransaction,
} from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { AppShell } from "@/components/layout/app-shell";
import { useI18n } from "@/components/providers/i18n-provider";
import { HeroBanner } from "@/components/dashboard/hero-banner";
import { QuickActionsGrid } from "@/components/dashboard/quick-actions-grid";
import { TotalBalanceCard } from "@/components/dashboard/total-balance-card";
import { MonthlyBudgetCard } from "@/components/dashboard/monthly-budget-card";
import { MonthlySpendCard } from "@/components/dashboard/monthly-spend-card";
import { ProfitOverviewCard } from "@/components/dashboard/profit-overview-card";
import { RecentTransactionsCard } from "@/components/dashboard/recent-transactions-card";
import { FloatingAddButton } from "@/components/transactions/floating-add-button";
import { QuickAddSheet } from "@/components/transactions/quick-add-sheet";

export interface DashboardClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  hasHousehold: boolean;
  initialSettings: LocalSettings | null;
  initialTransactions?: LocalTransaction[];
  initialCategories?: LocalCategory[];
  initialShortcuts?: LocalShortcut[];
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
}: DashboardClientProps) {
  const { locale, t } = useI18n();
  const workspace = useWorkspaceData(userId, initialSettings);
  const [sheetOpen, setSheetOpen] = React.useState(false);

  const effectiveSettings = workspace.settings ?? initialSettings;
  const timezone = effectiveSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = effectiveSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = effectiveSettings?.number_format ?? "auto";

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

  const isLoading =
    workspace.loading &&
    initialTransactions.length === 0 &&
    initialCategories.length === 0;

  const nowDate = React.useMemo(() => new Date(), []);
  const todayDate = React.useMemo(
    () => getLocalDateKeyInTimezone(nowDate, timezone),
    [nowDate, timezone]
  );
  const currentMonthKey = todayDate.slice(0, 7);
  const prevMonthKey = shiftMonthKey(currentMonthKey, -1);

  const categoryMap = React.useMemo(
    () => new Map(activeCategories.map((c) => [c.id, c])),
    [activeCategories]
  );

  const thisMonthSummary = React.useMemo(
    () =>
      computePeriodTotals({
        transactions: activeTransactions,
        currency,
        filter: { monthKey: currentMonthKey },
      }),
    [activeTransactions, currency, currentMonthKey]
  );

  const prevMonthSummary = React.useMemo(
    () =>
      computePeriodTotals({
        transactions: activeTransactions,
        currency,
        filter: { monthKey: prevMonthKey },
      }),
    [activeTransactions, currency, prevMonthKey]
  );

  const momChange = React.useMemo(
    () =>
      computeMonthOverMonthChange(thisMonthSummary.netMinor, prevMonthSummary.netMinor),
    [thisMonthSummary.netMinor, prevMonthSummary.netMinor]
  );

  const sixMonthSeries = React.useMemo(
    () =>
      buildSixMonthBalanceSeries({
        transactions: activeTransactions,
        endMonthKey: currentMonthKey,
        currency,
        locale,
      }),
    [activeTransactions, currentMonthKey, currency, locale]
  );

  const monthlySpend = React.useMemo(
    () =>
      buildMonthlyCategorySpend({
        transactions: activeTransactions,
        categories: activeCategories,
        monthKey: currentMonthKey,
        currency,
        locale,
        uncategorizedLabel: t("categories.others"),
      }),
    [activeTransactions, activeCategories, currentMonthKey, currency, locale, t]
  );

  const profitSeries = React.useMemo(
    () =>
      buildMonthlyCumulativeNetSeries({
        transactions: activeTransactions,
        monthKey: currentMonthKey,
        todayDate,
        currency,
        locale,
      }),
    [activeTransactions, currentMonthKey, todayDate, currency, locale]
  );

  const recentTransactions = React.useMemo(
    () => getRecentTransactions(activeTransactions, 4),
    [activeTransactions]
  );

  const { name: resolvedName } = deriveDisplayNameAndInitials(displayName, userEmail);
  const greetingBucket = getGreetingBucketForTimezone(nowDate, timezone);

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
        {/* Desktop Center Column (8 cols) — contents on mobile/tablet for exact ordering */}
        <div className="contents lg:col-span-8 lg:flex lg:flex-col lg:gap-5">
          {/* 1. HERO BANNER (Order 1 on mobile & desktop) */}
          <div className="order-1 md:col-span-2 lg:order-none">
            <HeroBanner
              displayName={resolvedName}
              greetingBucket={greetingBucket}
              onAddTransaction={() => setSheetOpen(true)}
            />
          </div>

          {/* 2. FOUR QUICK ACTIONS (Order 3 on mobile after Total Balance; Row 2 on desktop) */}
          <div className="order-3 md:col-span-2 lg:order-none">
            <QuickActionsGrid onAddTransaction={() => setSheetOpen(true)} />
          </div>

          {/* Desktop Bottom Two Cards: Monthly Spend & Profit Overview */}
          <div className="contents lg:grid lg:grid-cols-2 lg:gap-5">
            {/* 5. MONTHLY SPEND (Order 4 on mobile) */}
            <div className="order-4 flex flex-col lg:order-none">
              <MonthlySpendCard
                loading={isLoading}
                error={workspace.error}
                totalDecimal={monthlySpend.totalDecimal}
                slices={monthlySpend.slices}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                onRetry={() => void workspace.reload()}
                onAddTransaction={() => setSheetOpen(true)}
              />
            </div>

            {/* 6. PROFIT OVERVIEW (Order 6 on mobile after Transactions) */}
            <div className="order-6 flex flex-col lg:order-none">
              <ProfitOverviewCard
                loading={isLoading}
                error={workspace.error}
                hasMonthActivity={thisMonthSummary.count > 0}
                thisMonthNetDecimal={thisMonthSummary.net}
                momChange={momChange}
                series={profitSeries}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                onRetry={() => void workspace.reload()}
                onAddTransaction={() => setSheetOpen(true)}
              />
            </div>
          </div>
        </div>

        {/* Desktop Right Column (4 cols) — contents on mobile/tablet */}
        <div className="contents lg:col-span-4 lg:flex lg:flex-col lg:gap-5">
          {/* 3. TOTAL BALANCE (Order 2 on mobile right after Hero!) */}
          <div className="order-2 md:col-span-2 lg:order-none">
            <TotalBalanceCard
              loading={isLoading}
              error={workspace.error}
              hasAnyTransactions={activeTransactions.length > 0}
              thisMonthNetDecimal={thisMonthSummary.net}
              momChange={momChange}
              series={sixMonthSeries}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              onRetry={() => void workspace.reload()}
              onAddTransaction={() => setSheetOpen(true)}
            />
          </div>

          {/* 4. MONTHLY BUDGET (Order 7 on mobile) */}
          <div className="order-7 lg:order-none">
            <MonthlyBudgetCard
              loading={isLoading}
              error={workspace.error}
              onRetry={() => void workspace.reload()}
            />
          </div>

          {/* 7. TRANSACTIONS (Order 5 on mobile before Profit Overview) */}
          <div className="order-5 flex flex-1 flex-col lg:order-none">
            <RecentTransactionsCard
              loading={isLoading}
              error={workspace.error}
              transactions={recentTransactions}
              categoryMap={categoryMap}
              timezone={timezone}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              onRetry={() => void workspace.reload()}
              onAddTransaction={() => setSheetOpen(true)}
            />
          </div>
        </div>
      </div>

      <FloatingAddButton onClick={() => setSheetOpen(true)} />

      <QuickAddSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        userId={userId}
        settings={effectiveSettings}
        categories={activeCategories}
        shortcuts={activeShortcuts}
        transactions={activeTransactions}
        hasHousehold={hasHousehold}
        initialDate={todayDate}
        onTransactionSaved={(saved) =>
          workspace.setTransactions((prev) => [
            saved,
            ...prev.filter((row) => row.id !== saved.id),
          ])
        }
        onTransactionRemoved={(id) =>
          workspace.setTransactions((prev) => prev.filter((row) => row.id !== id))
        }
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
