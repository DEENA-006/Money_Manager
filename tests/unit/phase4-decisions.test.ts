import { describe, expect, it } from "vitest";
import { computePeriodTotals } from "@/lib/dashboard/aggregations";
import {
  computeBudgetProgressList,
  computeMonthlyExpenseByCategory,
  getBudgetSeverity,
} from "@/lib/decisions/budgets";
import {
  computeEmergencyFundCoverage,
  computeGoalProgress,
  computeLeftoverSplitAllocation,
} from "@/lib/decisions/goals";
import {
  advanceDateByRepeatRule,
  computeDaysUntilDate,
  computeLoanSummary,
} from "@/lib/decisions/loans";
import { computeMonthForecast } from "@/lib/decisions/forecast";
import { collectDueReminderMatches } from "@/lib/decisions/due-reminders";
import type {
  BillDueRecord,
  BudgetRecord,
  LoanRecord,
  PlannedExpenseRecord,
  SavingsGoalRecord,
} from "@/lib/decisions/types";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";
import type { RecurringRuleRow } from "@/lib/recurring/processor";

const UID = "u-phase4";

function makeTx(
  id: string,
  type: "income" | "expense" | "goal_transfer",
  amount: string,
  tx_date: string,
  category_id: string | null = "cat-food"
): LocalTransaction {
  return {
    id,
    user_id: UID,
    household_id: null,
    category_id,
    type,
    amount,
    currency: "INR",
    item: id,
    note: null,
    tx_date,
    tx_at: `${tx_date}T08:00:00.000Z`,
    need_want: type === "expense" ? "need" : null,
    is_private: false,
    source: "manual",
    client_tx_id: id,
    recurring_rule_id: null,
    created_at: `${tx_date}T08:00:00.000Z`,
    updated_at: `${tx_date}T08:00:00.000Z`,
    deleted_at: null,
  };
}

describe("Phase 4 Decisions, Forecast, Safe-to-Spend, Budgets, Goals & Loans Math", () => {
  it("computes budget progress thresholds (<75% green, 75-100% orange, >100% red) and excludes goal_transfer from spend", () => {
    const categories: LocalCategory[] = [
      {
        id: "cat-food",
        user_id: UID,
        household_id: null,
        system_key: "food",
        name: "Food",
        is_custom_name: false,
        icon: "utensils",
        type: "expense",
        is_hidden: false,
        sort_order: 1,
        updated_at: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "cat-rent",
        user_id: UID,
        household_id: null,
        system_key: "rent_bills",
        name: "Rent/Bills",
        is_custom_name: false,
        icon: "home",
        type: "expense",
        is_hidden: false,
        sort_order: 2,
        updated_at: "2026-12-01T00:00:00.000Z",
      },
    ];

    const txs: LocalTransaction[] = [
      makeTx("t-inc", "income", "50000.00", "2026-12-01", null),
      makeTx("t-food", "expense", "8500.00", "2026-12-03", "cat-food"), // 85% of 10k -> warn + reached80
      makeTx("t-rent", "expense", "12500.00", "2026-12-04", "cat-rent"), // 125% of 10k -> over + reached100
      makeTx("t-goal", "goal_transfer", "20000.00", "2026-12-05", null), // Must NOT inflate spend!
    ];

    // Parity check: computePeriodTotals treats goal_transfer neutrally
    const totals = computePeriodTotals({ transactions: txs, currency: "INR" });
    expect(totals.income).toBe("50000.00");
    expect(totals.expense).toBe("21000.00");
    expect(totals.net).toBe("29000.00");

    const split = computeMonthlyExpenseByCategory({
      transactions: txs,
      categories,
      monthKey: "2026-12",
      currency: "INR",
    });
    expect(split.totalExpenseMinor).toBe(BigInt(2100000));

    const budgets: BudgetRecord[] = [
      {
        id: "b-overall",
        user_id: UID,
        household_id: null,
        category_id: null,
        amount: "40000.00", // 21,000 / 40,000 = 52.5% -> safe (green)
        period: "monthly",
        alert_80_enabled: true,
        alert_100_enabled: true,
        is_private: false,
        created_at: "",
        updated_at: "",
      },
      {
        id: "b-food",
        user_id: UID,
        household_id: null,
        category_id: "cat-food",
        amount: "10000.00", // 85% -> warn (orange), reached80 = true
        period: "monthly",
        alert_80_enabled: true,
        alert_100_enabled: true,
        is_private: false,
        created_at: "",
        updated_at: "",
      },
      {
        id: "b-rent",
        user_id: UID,
        household_id: null,
        category_id: "cat-rent",
        amount: "10000.00", // 125% -> over (red), reached100 = true
        period: "monthly",
        alert_80_enabled: true,
        alert_100_enabled: true,
        is_private: false,
        created_at: "",
        updated_at: "",
      },
    ];

    const list = computeBudgetProgressList({
      budgets,
      categories,
      totalExpenseMinor: split.totalExpenseMinor,
      byCategory: split.byCategory,
      currency: "INR",
      overallLabel: "Overall monthly budget",
      uncategorizedLabel: "Other",
    });

    const overall = list.find((b) => b.isOverall)!;
    const food = list.find((b) => b.categoryId === "cat-food")!;
    const rent = list.find((b) => b.categoryId === "cat-rent")!;

    expect(overall.severity).toBe("safe");
    expect(overall.percentage).toBe(52.5);
    expect(food.severity).toBe("warn");
    expect(food.reached80).toBe(true);
    expect(food.reached100).toBe(false);
    expect(rent.severity).toBe("over");
    expect(rent.reached100).toBe(true);
    expect(getBudgetSeverity(74.9)).toBe("safe");
    expect(getBudgetSeverity(75)).toBe("warn");
    expect(getBudgetSeverity(100)).toBe("warn");
    expect(getBudgetSeverity(100.1)).toBe("over");
  });

  it("calculates goal monthly needed, Emergency Fund months covered, and exact minor-unit leftover split", () => {
    const goal: SavingsGoalRecord = {
      id: "g-emg",
      user_id: UID,
      household_id: null,
      name: "Emergency",
      goal_type: "emergency_fund",
      target_amount: "120000.00",
      current_amount: "60000.00",
      target_date: "2027-06-07",
      leftover_split_pct: 60,
      is_archived: false,
      is_private: false,
      created_at: "",
      updated_at: "",
    };

    const progress = computeGoalProgress(goal, "2026-12-07", "INR");
    expect(progress.monthsRemaining).toBe(6);
    expect(progress.monthlyNeededDecimal).toBe("10000.00"); // 60,000 remaining / 6 months
    expect(progress.progressPct).toBe(50);

    // 2 months of expenses averaging ₹20,000 -> ₹60,000 emergency = 3.0 months covered
    const txs: LocalTransaction[] = [
      makeTx("tx1", "expense", "18000.00", "2026-11-10"),
      makeTx("tx2", "expense", "22000.00", "2026-12-05"),
      makeTx("tx3", "goal_transfer", "60000.00", "2026-12-06", null), // Excluded from expense avg
    ];
    const coverage = computeEmergencyFundCoverage({
      goals: [goal],
      transactions: txs,
      todayDate: "2026-12-07",
      currency: "INR",
    });
    expect(coverage.averageMonthlyExpenseDecimal).toBe("20000.00");
    expect(coverage.monthsCovered).toBe(3);

    // Zero expense history -> null coverage (no divide-by-zero)
    const emptyCov = computeEmergencyFundCoverage({
      goals: [goal],
      transactions: [],
      todayDate: "2026-12-07",
      currency: "INR",
    });
    expect(emptyCov.monthsCovered).toBeNull();

    // Leftover split distributes exact minor units with no lost paise across unequal shares
    const g2: SavingsGoalRecord = {
      ...goal,
      id: "g-trip",
      name: "Trip",
      goal_type: "savings",
      leftover_split_pct: 40,
    };
    const split = computeLeftoverSplitAllocation({
      totalLeftoverMinor: BigInt(1001), // ₹10.01 split 33.33% / 66.67%
      goals: [goal, g2],
      percentageMap: { "g-emg": 33.33, "g-trip": 66.67 },
      currency: "INR",
    });
    expect(split.totalAllocatedMinor).toBe(BigInt(1001));
  });

  it("handles month-end forecast & safe-to-spend across 28-day Feb, zero income, no history, and upcoming big expenses", () => {
    // Case 1: 28-day month (February 2026), halfway on Feb 14 -> remaining = 15 days (14..28)
    const recurring: RecurringRuleRow[] = [
      {
        id: "r1",
        user_id: UID,
        household_id: null,
        type: "expense",
        amount: "5000.00",
        currency: "INR",
        category_id: null,
        item: "Rent",
        note: null,
        need_want: "need",
        is_private: false,
        frequency: "monthly",
        day_of_month: 20,
        start_date: "2026-01-20",
        end_date: null,
        next_run_date: "2026-02-20",
        last_generated_date: "2026-01-20",
        is_paused: false,
      },
    ];
    const bills: BillDueRecord[] = [
      {
        id: "bill1",
        user_id: UID,
        name: "Internet",
        amount: "1000.00",
        category_id: null,
        due_date: "2026-02-22",
        repeat_rule: "monthly",
        status: "upcoming",
        paid_at: null,
        linked_transaction_id: null,
        notes: null,
        created_at: "",
        updated_at: "",
      },
    ];
    const baseFeb = computeMonthForecast({
      todayDate: "2026-02-14",
      monthKey: "2026-02",
      actualIncomeMinor: BigInt(3000000), // ₹30,000
      actualExpenseMinor: BigInt(700000), // ₹7,000 in 14 days = ₹500/day
      recurringRules: recurring,
      billsDues: bills,
      plannedExpenses: [],
      currency: "INR",
    });
    expect(baseFeb.totalDaysInMonth).toBe(28);
    expect(baseFeb.remainingDaysInclusive).toBe(15);
    // Available = 30,000 - 7,000 - 5,000 (rent) - 1,000 (bill) = ₹17,000 -> 17000 / 15 = 1133.33/day
    expect(baseFeb.safeToSpendPerDayDecimal).toBe("1133.33");

    // Adding an upcoming ₹5,000 planned expense in Feb reduces forecast by exactly ₹5,000
    const planned: PlannedExpenseRecord[] = [
      {
        id: "p1",
        user_id: UID,
        name: "Family Function",
        amount: "5000.00",
        planned_date: "2026-02-25",
        category_hint: null,
        notes: null,
        status: "planned",
        linked_transaction_id: null,
        created_at: "",
        updated_at: "",
      },
    ];
    const withBigExpense = computeMonthForecast({
      todayDate: "2026-02-14",
      monthKey: "2026-02",
      actualIncomeMinor: BigInt(3000000),
      actualExpenseMinor: BigInt(700000),
      recurringRules: recurring,
      billsDues: bills,
      plannedExpenses: planned,
      currency: "INR",
    });
    expect(
      baseFeb.projectedMonthEndBalanceMinor -
        withBigExpense.projectedMonthEndBalanceMinor
    ).toBe(BigInt(500000));
    expect(withBigExpense.safeToSpendPerDayDecimal).toBe("800.00"); // 12,000 / 15 = 800.00

    // Case 2: Zero income edge case
    const zeroIncome = computeMonthForecast({
      todayDate: "2026-02-10",
      monthKey: "2026-02",
      actualIncomeMinor: BigInt(0),
      actualExpenseMinor: BigInt(200000),
      currency: "INR",
    });
    expect(zeroIncome.projectedMonthEndBalanceMinor < BigInt(0)).toBe(true);
    expect(zeroIncome.safeToSpendPerDayDecimal).toBe("0.00");

    // Case 3: No history edge case
    const noHistory = computeMonthForecast({
      todayDate: "2026-02-01",
      monthKey: "2026-02",
      actualIncomeMinor: BigInt(0),
      actualExpenseMinor: BigInt(0),
      currency: "INR",
    });
    expect(noHistory.hasHistory).toBe(false);
    expect(noHistory.projectedMonthEndBalanceDecimal).toBe("0.00");
    expect(noHistory.safeToSpendPerDayDecimal).toBe("0.00");

    // Case 4: Leap-year 29-day Feb check
    const leapFeb = computeMonthForecast({
      todayDate: "2028-02-01",
      monthKey: "2028-02",
      actualIncomeMinor: BigInt(290000),
      actualExpenseMinor: BigInt(0),
      currency: "INR",
    });
    expect(leapFeb.totalDaysInMonth).toBe(29);
    expect(leapFeb.safeToSpendPerDayDecimal).toBe("100.00");
  });

  it("computes loan outstanding, interest estimation, repeat date advancement, and 3-day / 1-day local due reminders", () => {
    const loan: LoanRecord = {
      id: "l1",
      user_id: UID,
      name: "Gold Loan",
      loan_type: "gold",
      lender: "Muthoot",
      principal_amount: "100000.00",
      annual_interest_rate: 12,
      emi_amount: "10000.00",
      paid_amount: "40000.00",
      due_date: "2026-12-10",
      repeat_rule: "monthly",
      status: "active",
      notes: null,
      created_at: "",
      updated_at: "",
    };

    const summary = computeLoanSummary(loan, "2026-12-07", "INR");
    expect(summary.outstandingDecimal).toBe("60000.00");
    expect(summary.estimatedAnnualInterestDecimal).toBe("7200.00");
    expect(summary.estimatedMonthlyInterestDecimal).toBe("600.00");
    expect(summary.estimatedPayoffMonths).toBe(7);
    expect(summary.daysUntilDue).toBe(3);

    // Month-end date clamping on repeat advance (Jan 31 -> Feb 28)
    expect(advanceDateByRepeatRule("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(advanceDateByRepeatRule("2026-12-10", "none")).toBeNull();
    expect(computeDaysUntilDate("2026-12-10", "2026-12-07")).toBe(3);

    const bills: BillDueRecord[] = [
      {
        id: "b-3d",
        user_id: UID,
        name: "Rent Due",
        amount: "15000.00",
        category_id: null,
        due_date: "2026-12-10",
        repeat_rule: "monthly",
        status: "upcoming",
        paid_at: null,
        linked_transaction_id: null,
        notes: null,
        created_at: "",
        updated_at: "",
      },
      {
        id: "b-1d",
        user_id: UID,
        name: "Water Bill",
        amount: "450.00",
        category_id: null,
        due_date: "2026-12-08",
        repeat_rule: "monthly",
        status: "upcoming",
        paid_at: null,
        linked_transaction_id: null,
        notes: null,
        created_at: "",
        updated_at: "",
      },
      {
        id: "b-paid",
        user_id: UID,
        name: "Already Paid",
        amount: "500.00",
        category_id: null,
        due_date: "2026-12-10",
        repeat_rule: "none",
        status: "paid",
        paid_at: "2026-12-06T00:00:00Z",
        linked_transaction_id: null,
        notes: null,
        created_at: "",
        updated_at: "",
      },
    ];

    const matches = collectDueReminderMatches({
      bills,
      loans: [loan],
      localDate: "2026-12-07",
      reminderDaysBefore: [3, 1],
    });

    expect(matches.map((m) => m.alertKey)).toEqual([
      "due:bill:b-3d:2026-12-10:d3",
      "due:bill:b-1d:2026-12-08:d1",
      "due:loan:l1:2026-12-10:d3",
    ]);
  });
});
