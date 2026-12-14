"use client";

import * as React from "react";
import Link from "next/link";
import { Landmark, PiggyBank, ShieldAlert, TrendingUp, Wallet } from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { computePeriodTotals } from "@/lib/dashboard/aggregations";
import { computeMonthForecast } from "@/lib/decisions/forecast";
import { computeEmergencyFundCoverage } from "@/lib/decisions/goals";
import { computeLoanSummary } from "@/lib/decisions/loans";
import type { Phase4WorkspaceBundle } from "@/lib/decisions/types";
import { formatCurrency } from "@/lib/format/currency";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
  subtractMinor,
} from "@/lib/money/amount";
import type {
  LocalSettings,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import { WidgetCard } from "@/components/dashboard/shared-card-chrome";
import { LazyHonestProgressBar } from "@/components/motion/lazy-celebration";

export interface BalanceClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  initialSettings: LocalSettings | null;
  initialTransactions?: LocalTransaction[];
  initialSummaries?: LocalSummaryCache | null;
  initialDecisions?: Phase4WorkspaceBundle;
  initialTodayDate?: string;
}

export function BalanceClient({
  userId,
  userEmail,
  displayName = null,
  initialSettings,
  initialTransactions = [],
  initialSummaries = null,
  initialDecisions,
  initialTodayDate,
}: BalanceClientProps) {
  const { locale, t } = useI18n();
  const workspace = useWorkspaceData(
    userId,
    initialSettings,
    initialSummaries,
    initialDecisions
  );

  const effectiveSettings = workspace.settings ?? initialSettings;
  const timezone = effectiveSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = effectiveSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = effectiveSettings?.number_format ?? "auto";
  const todayDate = React.useMemo(
    () => initialTodayDate ?? getLocalDateKeyInTimezone(new Date(), timezone),
    [initialTodayDate, timezone]
  );
  const currentMonthKey = todayDate.slice(0, 7);

  const activeTransactions =
    workspace.transactions.length > 0 || !workspace.loading
      ? workspace.transactions
      : initialTransactions;
  const activeSummaries = workspace.summaries ?? initialSummaries;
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

  // Exact period totals matching / and /history
  const monthTotals = React.useMemo(() => {
    const cached =
      workspace.pendingTransactionCount === 0
        ? activeSummaries?.monthly.find((m) => m.month_key === currentMonthKey)
        : undefined;
    if (cached) {
      const incomeMinor = parseDecimalMoneyToMinor(String(cached.total_in), currency);
      const expenseMinor = parseDecimalMoneyToMinor(String(cached.total_out), currency);
      const netMinor = subtractMinor(incomeMinor, expenseMinor);
      return {
        incomeMinor,
        expenseMinor,
        netMinor,
        income: minorToDecimalString(incomeMinor, currency),
        expense: minorToDecimalString(expenseMinor, currency),
        net: minorToDecimalString(netMinor, currency),
      };
    }
    return computePeriodTotals({
      transactions: activeTransactions,
      currency,
      filter: { monthKey: currentMonthKey },
    });
  }, [
    activeSummaries,
    activeTransactions,
    currency,
    currentMonthKey,
    workspace.pendingTransactionCount,
  ]);

  const totalGoalsMinor = React.useMemo(
    () =>
      activeGoals.reduce(
        (acc, g) =>
          addMinor(acc, parseDecimalMoneyToMinor(String(g.current_amount), currency)),
        BigInt(0)
      ),
    [activeGoals, currency]
  );

  const loanTotals = React.useMemo(() => {
    let outstandingMinor = BigInt(0);
    for (const loan of activeLoans) {
      if (loan.status !== "active") continue;
      outstandingMinor = addMinor(
        outstandingMinor,
        computeLoanSummary(loan, todayDate, currency).outstandingMinor
      );
    }
    return {
      outstandingMinor,
      outstandingDecimal: minorToDecimalString(outstandingMinor, currency),
    };
  }, [activeLoans, currency, todayDate]);

  const combinedPositionMinor = subtractMinor(
    addMinor(monthTotals.netMinor, totalGoalsMinor),
    loanTotals.outstandingMinor
  );

  const forecast = React.useMemo(
    () =>
      computeMonthForecast({
        todayDate,
        monthKey: currentMonthKey,
        actualIncomeMinor: monthTotals.incomeMinor,
        actualExpenseMinor: monthTotals.expenseMinor,
        recurringRules: workspace.recurringRules,
        billsDues: activeBills,
        loans: activeLoans,
        plannedExpenses: activePlanned,
        currency,
      }),
    [
      todayDate,
      currentMonthKey,
      monthTotals.incomeMinor,
      monthTotals.expenseMinor,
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
        transactions: activeTransactions,
        summaryCache: activeSummaries,
        todayDate,
        currency,
      }),
    [activeGoals, activeTransactions, activeSummaries, todayDate, currency]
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
        <div>
          <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {t("decisions.balanceTitle")}
          </h1>
          <p className="mt-0.5 break-words text-sm text-muted-foreground">
            {t("decisions.balanceSubtitle")}
          </p>
        </div>

        {workspace.loading && activeTransactions.length === 0 && !activeSummaries && (
          <LazyHonestProgressBar
            title={t("motion.progressTitle")}
            percent={55}
            steps={[
              {
                id: "read",
                label: t("motion.stepReadingData"),
                status: "done",
              },
              {
                id: "forecast",
                label: t("motion.stepCalculatingForecast"),
                status: "active",
              },
            ]}
          />
        )}

        {workspace.loading && activeTransactions.length === 0 && !activeSummaries && (
          <LazyHonestProgressBar
            title={t("motion.progressTitle")}
            percent={55}
            steps={[
              {
                id: "read",
                label: t("motion.stepReadingData"),
                status: "done",
              },
              {
                id: "forecast",
                label: t("motion.stepCalculatingForecast"),
                status: "active",
              },
            ]}
          />
        )}

        {/* Summary KPI Grid: Income, Expense, Net Balance, Goals, Loans */}
        <section
          aria-label={t("decisions.balanceTitle")}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4"
        >
          <div className="card-soft-surface w-full min-w-0 rounded-[18px] bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {t("decisions.incomeLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-income tabular-nums">
              {formatCurrency(monthTotals.income, { currency, numberFormat, locale })}
            </p>
          </div>

          <div className="card-soft-surface w-full min-w-0 rounded-[18px] bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {t("decisions.expenseLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-expense tabular-nums">
              {formatCurrency(monthTotals.expense, { currency, numberFormat, locale })}
            </p>
          </div>

          <div className="card-soft-surface w-full min-w-0 rounded-[18px] bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {t("decisions.netBalanceLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {formatCurrency(monthTotals.net, { currency, numberFormat, locale })}
            </p>
          </div>

          <div className="card-soft-surface w-full min-w-0 rounded-[18px] bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {t("decisions.goalsTotalLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-primary tabular-nums">
              {formatCurrency(minorToDecimalString(totalGoalsMinor, currency), {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>

          <div className="card-soft-surface w-full min-w-0 rounded-[18px] bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {t("decisions.loansTotalLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-expense tabular-nums">
              {formatCurrency(loanTotals.outstandingDecimal, {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>

          <div className="card-soft-surface w-full min-w-0 rounded-[18px] bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {t("decisions.netWorthPositionLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {formatCurrency(minorToDecimalString(combinedPositionMinor, currency), {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>
        </section>

        {/* Month-end Forecast & Safe-to-Spend (Estimates) */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
          <div className="w-full min-w-0 md:col-span-1 lg:col-span-7">
            <WidgetCard
              title={t("decisions.forecastTitle")}
              headerRight={
                <span className="shrink-0 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-accent-foreground">
                  {t("decisions.estimateBadge")}
                </span>
              }
            >
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-border bg-background/60 p-3.5">
                    <p className="text-xs text-muted-foreground">
                      {t("decisions.monthEndBalanceLabel")}
                    </p>
                    <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
                      {formatCurrency(forecast.projectedMonthEndBalanceDecimal, {
                        currency,
                        numberFormat,
                        locale,
                      })}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-border bg-background/60 p-3.5">
                    <p className="text-xs text-muted-foreground">
                      {t("decisions.safeToSpendLabel")}
                    </p>
                    <p className="mt-1 font-display text-xl font-bold text-primary tabular-nums">
                      {formatCurrency(forecast.safeToSpendPerDayDecimal, {
                        currency,
                        numberFormat,
                        locale,
                      })}
                    </p>
                  </div>
                </div>

                {!forecast.hasHistory ? (
                  <p className="text-xs text-muted-foreground">
                    {t("decisions.forecastNoHistory")}
                  </p>
                ) : (
                  <ul className="space-y-1.5 rounded-2xl border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                    <li className="flex items-center gap-2">
                      <TrendingUp
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span>
                        {t("decisions.forecastBreakdownRecurring", {
                          inflow: formatCurrency(
                            minorToDecimalString(
                              forecast.expectedRecurringIncomeMinor,
                              currency
                            ),
                            { currency, numberFormat, locale }
                          ),
                          outflow: formatCurrency(
                            minorToDecimalString(
                              forecast.expectedRecurringExpenseMinor,
                              currency
                            ),
                            { currency, numberFormat, locale }
                          ),
                        })}
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Landmark
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span>
                        {t("decisions.forecastBreakdownDues", {
                          amount: formatCurrency(
                            minorToDecimalString(
                              addMinor(
                                forecast.upcomingBillsMinor,
                                forecast.upcomingLoanEmisMinor
                              ),
                              currency
                            ),
                            { currency, numberFormat, locale }
                          ),
                        })}
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Wallet
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span>
                        {t("decisions.forecastBreakdownPlanned", {
                          amount: formatCurrency(
                            minorToDecimalString(
                              forecast.upcomingPlannedExpensesMinor,
                              currency
                            ),
                            { currency, numberFormat, locale }
                          ),
                        })}
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <PiggyBank
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span>
                        {t("decisions.forecastBreakdownPace", {
                          amount: formatCurrency(
                            minorToDecimalString(
                              forecast.projectedFuturePaceExpenseMinor,
                              currency
                            ),
                            { currency, numberFormat, locale }
                          ),
                        })}
                      </span>
                    </li>
                  </ul>
                )}
              </div>
            </WidgetCard>
          </div>

          <div className="w-full min-w-0 md:col-span-1 lg:col-span-5">
            <WidgetCard
              title={t("decisions.emergencyTitle")}
              subtitle={t("decisions.emergencySubtitle")}
            >
              <div className="space-y-4">
                <div className="flex items-center gap-3 rounded-2xl border border-border bg-background/60 p-3.5">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                    <ShieldAlert className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">
                      {emergencyCoverage.monthsCovered !== null
                        ? t("decisions.emergencyCoveredLabel", {
                            months: emergencyCoverage.monthsCovered.toFixed(1),
                          })
                        : t("decisions.emergencyCreateHint")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {emergencyCoverage.averageMonthlyExpenseMinor > BigInt(0)
                        ? t("decisions.emergencyAvgMonthlyLabel", {
                            amount: formatCurrency(
                              emergencyCoverage.averageMonthlyExpenseDecimal,
                              { currency, numberFormat, locale }
                            ),
                          })
                        : t("decisions.emergencyNoHistory")}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <Link
                    href="/budget"
                    className="flex min-h-11 w-full items-center justify-between rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
                  >
                    <span>{t("decisions.openBudgetPage")}</span>
                  </Link>
                  <Link
                    href="/goals"
                    className="flex min-h-11 w-full items-center justify-between rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
                  >
                    <span>{t("decisions.openGoalsPage")}</span>
                  </Link>
                  <Link
                    href="/dues"
                    className="flex min-h-11 w-full items-center justify-between rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
                  >
                    <span>{t("decisions.openDuesPage")}</span>
                  </Link>
                </div>
              </div>
            </WidgetCard>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
