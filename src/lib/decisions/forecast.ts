import type { AppLocale } from "@/config/app";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
  subtractMinor,
} from "@/lib/money/amount";
import type { CategorySpendSlice } from "@/lib/dashboard/aggregations";

type TranslateFn = (key: string, params?: Record<string, string | number>) => string;
import type { RecurringRuleRow } from "@/lib/recurring/processor";
import { daysInMonth, getNextOccurrenceDate } from "@/lib/recurring/schedule";
import type { BudgetProgressItem } from "@/lib/decisions/budgets";
import type { EmergencyFundCoverage } from "@/lib/decisions/goals";
import { computeDaysUntilDate } from "@/lib/decisions/loans";
import type {
  BillDueRecord,
  LoanRecord,
  PlannedExpenseRecord,
} from "@/lib/decisions/types";

export interface MonthForecastSummary {
  monthKey: string;
  totalDaysInMonth: number;
  daysElapsed: number;
  remainingDaysInclusive: number;
  actualIncomeMinor: bigint;
  actualExpenseMinor: bigint;
  expectedRecurringIncomeMinor: bigint;
  expectedRecurringExpenseMinor: bigint;
  upcomingBillsMinor: bigint;
  upcomingLoanEmisMinor: bigint;
  upcomingPlannedExpensesMinor: bigint;
  projectedFuturePaceExpenseMinor: bigint;
  projectedMonthEndBalanceMinor: bigint;
  projectedMonthEndBalanceDecimal: string;
  availableForRestOfMonthMinor: bigint;
  safeToSpendPerDayMinor: bigint;
  safeToSpendPerDayDecimal: string;
  hasHistory: boolean;
}

export interface DecisionInsightItem {
  id: string;
  kind:
    | "top_category"
    | "cut_third_savings"
    | "spend_comparison"
    | "budget_over"
    | "budget_warn"
    | "due_soon"
    | "safe_to_spend"
    | "planned_expense"
    | "emergency_fund"
    | "leftover_split";
  title: string;
  href: string;
  tone: "info" | "warn" | "danger" | "positive";
}

function listRemainingOccurrencesInMonth(
  rule: RecurringRuleRow,
  startWindowDate: string,
  monthEndDate: string
): string[] {
  if (rule.is_paused) return [];
  const dates: string[] = [];
  let cursor = rule.last_generated_date;
  for (let guard = 0; guard < 35; guard += 1) {
    const nextDate = getNextOccurrenceDate(rule, cursor);
    if (rule.end_date && nextDate > rule.end_date) break;
    if (nextDate > monthEndDate) break;
    if (nextDate >= startWindowDate) {
      dates.push(nextDate);
    }
    cursor = nextDate;
  }
  return dates;
}

/**
 * Estimates month-end balance and daily safe-to-spend allowance for the active month
 * using integer minor units. Explicitly handles 28/29/30/31-day months, zero income,
 * and empty transaction history without division by zero or floating-point drift.
 */
export function computeMonthForecast({
  todayDate,
  monthKey,
  actualIncomeMinor,
  actualExpenseMinor,
  recurringRules = [],
  billsDues = [],
  loans = [],
  plannedExpenses = [],
  currency = "INR",
}: {
  todayDate: string;
  monthKey: string;
  actualIncomeMinor: bigint;
  actualExpenseMinor: bigint;
  recurringRules?: RecurringRuleRow[];
  billsDues?: BillDueRecord[];
  loans?: LoanRecord[];
  plannedExpenses?: PlannedExpenseRecord[];
  currency?: string;
}): MonthForecastSummary {
  const [y, m] = monthKey.split("-").map(Number);
  const totalDaysInMonth = daysInMonth(y, m);
  const monthStart = `${monthKey}-01`;
  const monthEnd = `${monthKey}-${String(totalDaysInMonth).padStart(2, "0")}`;

  const currentMonth = todayDate.slice(0, 7);
  let dayOfMonth = 1;
  if (monthKey === currentMonth) {
    dayOfMonth = Math.min(
      totalDaysInMonth,
      Math.max(1, Number(todayDate.slice(8, 10)))
    );
  } else if (monthKey < currentMonth) {
    dayOfMonth = totalDaysInMonth;
  } else {
    dayOfMonth = 1;
  }

  const daysElapsed = monthKey <= currentMonth ? dayOfMonth : 0;
  const remainingDaysInclusive =
    monthKey < currentMonth
      ? 1
      : monthKey > currentMonth
        ? totalDaysInMonth
        : Math.max(1, totalDaysInMonth - dayOfMonth + 1);
  const futureDaysAfterToday =
    monthKey === currentMonth
      ? Math.max(0, totalDaysInMonth - dayOfMonth)
      : monthKey > currentMonth
        ? totalDaysInMonth
        : 0;

  const scheduleStart =
    monthKey === currentMonth
      ? todayDate
      : monthKey > currentMonth
        ? monthStart
        : "9999-12-31";

  let expectedRecurringIncomeMinor = BigInt(0);
  let expectedRecurringExpenseMinor = BigInt(0);
  for (const rule of recurringRules) {
    const hits = listRemainingOccurrencesInMonth(rule, scheduleStart, monthEnd);
    if (hits.length === 0) continue;
    const ruleMinor = parseDecimalMoneyToMinor(
      String(rule.amount),
      rule.currency || currency
    );
    const totalForMonth = ruleMinor * BigInt(hits.length);
    if (rule.type === "income") {
      expectedRecurringIncomeMinor = addMinor(
        expectedRecurringIncomeMinor,
        totalForMonth
      );
    } else {
      expectedRecurringExpenseMinor = addMinor(
        expectedRecurringExpenseMinor,
        totalForMonth
      );
    }
  }

  let upcomingBillsMinor = BigInt(0);
  for (const bill of billsDues) {
    if (bill.status !== "upcoming") continue;
    if (bill.due_date >= monthStart && bill.due_date <= monthEnd) {
      upcomingBillsMinor = addMinor(
        upcomingBillsMinor,
        parseDecimalMoneyToMinor(String(bill.amount), currency)
      );
    }
  }

  let upcomingLoanEmisMinor = BigInt(0);
  for (const loan of loans) {
    if (loan.status !== "active" || !loan.due_date || !loan.emi_amount) continue;
    if (loan.due_date >= monthStart && loan.due_date <= monthEnd) {
      upcomingLoanEmisMinor = addMinor(
        upcomingLoanEmisMinor,
        parseDecimalMoneyToMinor(String(loan.emi_amount), currency)
      );
    }
  }

  let upcomingPlannedExpensesMinor = BigInt(0);
  for (const planned of plannedExpenses) {
    if (planned.status !== "planned") continue;
    if (planned.planned_date >= monthStart && planned.planned_date <= monthEnd) {
      upcomingPlannedExpensesMinor = addMinor(
        upcomingPlannedExpensesMinor,
        parseDecimalMoneyToMinor(String(planned.amount), currency)
      );
    }
  }

  // Pace projection strictly for remaining future days after today
  const projectedFuturePaceExpenseMinor =
    daysElapsed > 0 && futureDaysAfterToday > 0 && actualExpenseMinor > BigInt(0)
      ? (actualExpenseMinor * BigInt(futureDaysAfterToday) +
          BigInt(Math.floor(daysElapsed / 2))) /
        BigInt(daysElapsed)
      : BigInt(0);

  const totalProjectedIncome = addMinor(
    actualIncomeMinor,
    expectedRecurringIncomeMinor
  );
  const remainingCommittedOutflows = addMinor(
    addMinor(expectedRecurringExpenseMinor, upcomingBillsMinor),
    addMinor(upcomingLoanEmisMinor, upcomingPlannedExpensesMinor)
  );

  const availableForRestOfMonthMinor = subtractMinor(
    totalProjectedIncome,
    addMinor(actualExpenseMinor, remainingCommittedOutflows)
  );

  const projectedMonthEndBalanceMinor = subtractMinor(
    availableForRestOfMonthMinor,
    projectedFuturePaceExpenseMinor
  );

  const safeToSpendPerDayMinor =
    availableForRestOfMonthMinor > BigInt(0)
      ? availableForRestOfMonthMinor / BigInt(remainingDaysInclusive)
      : BigInt(0);

  const hasHistory =
    actualIncomeMinor > BigInt(0) ||
    actualExpenseMinor > BigInt(0) ||
    expectedRecurringIncomeMinor > BigInt(0) ||
    expectedRecurringExpenseMinor > BigInt(0) ||
    upcomingBillsMinor > BigInt(0) ||
    upcomingLoanEmisMinor > BigInt(0) ||
    upcomingPlannedExpensesMinor > BigInt(0);

  return {
    monthKey,
    totalDaysInMonth,
    daysElapsed,
    remainingDaysInclusive,
    actualIncomeMinor,
    actualExpenseMinor,
    expectedRecurringIncomeMinor,
    expectedRecurringExpenseMinor,
    upcomingBillsMinor,
    upcomingLoanEmisMinor,
    upcomingPlannedExpensesMinor,
    projectedFuturePaceExpenseMinor,
    projectedMonthEndBalanceMinor,
    projectedMonthEndBalanceDecimal: minorToDecimalString(
      projectedMonthEndBalanceMinor,
      currency
    ),
    availableForRestOfMonthMinor,
    safeToSpendPerDayMinor,
    safeToSpendPerDayDecimal: minorToDecimalString(safeToSpendPerDayMinor, currency),
    hasHistory,
  };
}

export function buildDecisionInsights({
  forecast,
  budgetProgress,
  emergencyCoverage,
  leftoverAllocatableMinor,
  categorySpend,
  loans,
  billsDues,
  plannedExpenses,
  todayDate,
  prevMonthExpenseMinor,
  currency = "INR",
  numberFormat = "auto",
  locale = "en",
  t,
}: {
  forecast: MonthForecastSummary;
  budgetProgress: BudgetProgressItem[];
  emergencyCoverage: EmergencyFundCoverage;
  leftoverAllocatableMinor: bigint;
  categorySpend: {
    totalMinor: bigint;
    totalDecimal: string;
    slices: CategorySpendSlice[];
  };
  loans: LoanRecord[];
  billsDues: BillDueRecord[];
  plannedExpenses: PlannedExpenseRecord[];
  todayDate: string;
  prevMonthExpenseMinor?: bigint;
  currency?: string;
  numberFormat?: NumberFormatMode;
  locale?: AppLocale;
  t: TranslateFn;
}): DecisionInsightItem[] {
  const insights: DecisionInsightItem[] = [];

  // 1. Due bills & loans within the next 7 days (or overdue)
  const soonDues: Array<{ id: string; name: string; days: number }> = [];
  for (const bill of billsDues) {
    if (bill.status !== "upcoming") continue;
    const days = computeDaysUntilDate(bill.due_date, todayDate);
    if (days <= 7) soonDues.push({ id: `bill-${bill.id}`, name: bill.name, days });
  }
  for (const loan of loans) {
    if (loan.status !== "active" || !loan.due_date) continue;
    const days = computeDaysUntilDate(loan.due_date, todayDate);
    if (days <= 7) soonDues.push({ id: `loan-${loan.id}`, name: loan.name, days });
  }
  soonDues.sort((a, b) => a.days - b.days);

  if (soonDues.length > 0) {
    const first = soonDues[0]!;
    const title =
      first.days < 0
        ? t("dashboard.insights.dueOverdue", {
            name: first.name,
            days: Math.abs(first.days),
          })
        : first.days === 0
          ? t("dashboard.insights.dueToday", { name: first.name })
          : first.days === 1
            ? t("dashboard.insights.dueTomorrow", { name: first.name })
            : t("dashboard.insights.dueInDays", { name: first.name, days: first.days });
    insights.push({
      id: first.id,
      kind: "due_soon",
      title,
      href: "/dues",
      tone: first.days <= 1 ? "danger" : "warn",
    });
  }

  // 2. Budget warnings (>= 100% or >= 80%)
  const overBudget = budgetProgress.find((b) => b.reached100);
  const nearBudget = budgetProgress.find((b) => b.reached80);
  if (overBudget) {
    insights.push({
      id: `budget-over-${overBudget.id}`,
      kind: "budget_over",
      title: t("dashboard.insights.budgetOver", {
        name: overBudget.label,
        pct: Math.round(overBudget.percentage),
      }),
      href: "/budget",
      tone: "danger",
    });
  } else if (nearBudget) {
    insights.push({
      id: `budget-warn-${nearBudget.id}`,
      kind: "budget_warn",
      title: t("dashboard.insights.budgetNear", {
        name: nearBudget.label,
        pct: Math.round(nearBudget.percentage),
      }),
      href: "/budget",
      tone: "warn",
    });
  }

  // 3. Top spending category share + 1/3 reduction rule-based savings
  if (categorySpend.slices.length > 0) {
    const top = categorySpend.slices[0]!;
    insights.push({
      id: `top-cat-${top.categoryId}`,
      kind: "top_category",
      title: t("dashboard.insights.topCategoryShare", {
        category: top.label,
        pct: top.percentage,
      }),
      href: "/analytics",
      tone: "info",
    });

    const savedMinor = top.amountMinor / BigInt(3);
    if (savedMinor > BigInt(0)) {
      insights.push({
        id: `cut-third-${top.categoryId}`,
        kind: "cut_third_savings",
        title: t("dashboard.insights.cutThirdSavings", {
          category: top.label,
          amount: formatCurrency(top.amountDecimal, {
            currency,
            numberFormat,
            locale,
          }),
          saved: formatCurrency(minorToDecimalString(savedMinor, currency), {
            currency,
            numberFormat,
            locale,
          }),
        }),
        href: "/budget",
        tone: "info",
      });
    }
  }

  // 3b. Plain-language month-over-month spend change
  if (
    prevMonthExpenseMinor !== undefined &&
    prevMonthExpenseMinor > BigInt(0) &&
    forecast.actualExpenseMinor > BigInt(0) &&
    forecast.actualExpenseMinor !== prevMonthExpenseMinor
  ) {
    const isHigher = forecast.actualExpenseMinor > prevMonthExpenseMinor;
    const deltaMinor = isHigher
      ? subtractMinor(forecast.actualExpenseMinor, prevMonthExpenseMinor)
      : subtractMinor(prevMonthExpenseMinor, forecast.actualExpenseMinor);
    const pct = Number((deltaMinor * BigInt(100)) / prevMonthExpenseMinor);
    if (pct >= 5) {
      insights.push({
        id: "spend-comparison",
        kind: "spend_comparison",
        title: t(
          isHigher
            ? "dashboard.insights.spendUpVsLastMonth"
            : "dashboard.insights.spendDownVsLastMonth",
          {
            pct,
            amount: formatCurrency(minorToDecimalString(deltaMinor, currency), {
              currency,
              numberFormat,
              locale,
            }),
          }
        ),
        href: "/analytics",
        tone: isHigher ? "warn" : "positive",
      });
    }
  }

  // 4. Safe to spend per day estimate
  if (forecast.hasHistory) {
    insights.push({
      id: "safe-to-spend",
      kind: "safe_to_spend",
      title: t("dashboard.insights.safeToSpendPerDay", {
        amount: formatCurrency(forecast.safeToSpendPerDayDecimal, {
          currency,
          numberFormat,
          locale,
        }),
      }),
      href: "/balance",
      tone: forecast.safeToSpendPerDayMinor > BigInt(0) ? "positive" : "warn",
    });
  }

  // 5. Upcoming big expense within 30 days
  const nextBig = plannedExpenses
    .filter((p) => p.status === "planned")
    .map((p) => ({
      item: p,
      days: computeDaysUntilDate(p.planned_date, todayDate),
    }))
    .filter((entry) => entry.days >= 0 && entry.days <= 30)
    .sort((a, b) => a.days - b.days)[0];

  if (nextBig) {
    insights.push({
      id: `planned-${nextBig.item.id}`,
      kind: "planned_expense",
      title: t("dashboard.insights.plannedSoon", {
        name: nextBig.item.name,
        amount: formatCurrency(String(nextBig.item.amount), {
          currency,
          numberFormat,
          locale,
        }),
        days: nextBig.days,
      }),
      href: "/budget#planned",
      tone: "info",
    });
  }

  // 6. Emergency fund coverage
  if (emergencyCoverage.hasEmergencyGoal && emergencyCoverage.monthsCovered !== null) {
    insights.push({
      id: "emergency-coverage",
      kind: "emergency_fund",
      title: t("dashboard.insights.emergencyMonths", {
        months: emergencyCoverage.monthsCovered.toFixed(1),
      }),
      href: "/goals",
      tone: emergencyCoverage.monthsCovered >= 3 ? "positive" : "info",
    });
  }

  // 7. Month-end leftover balance prompt (when leftover > 0)
  if (leftoverAllocatableMinor > BigInt(0)) {
    insights.push({
      id: "leftover-split",
      kind: "leftover_split",
      title: t("dashboard.insights.leftoverAvailable", {
        amount: formatCurrency(
          minorToDecimalString(leftoverAllocatableMinor, currency),
          { currency, numberFormat, locale }
        ),
      }),
      href: "/goals#leftover",
      tone: "positive",
    });
  }

  return insights.slice(0, 6);
}
