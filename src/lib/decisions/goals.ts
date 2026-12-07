import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
  subtractMinor,
} from "@/lib/money/amount";
import type { LocalSummaryCache, LocalTransaction } from "@/lib/offline/db";
import type { SavingsGoalRecord } from "@/lib/decisions/types";

export interface GoalProgressSummary {
  goal: SavingsGoalRecord;
  targetMinor: bigint;
  targetDecimal: string;
  savedMinor: bigint;
  savedDecimal: string;
  remainingMinor: bigint;
  remainingDecimal: string;
  progressPct: number;
  monthsRemaining: number | null;
  monthlyNeededMinor: bigint | null;
  monthlyNeededDecimal: string | null;
  isCompleted: boolean;
  isPastDue: boolean;
}

export interface EmergencyFundCoverage {
  hasEmergencyGoal: boolean;
  emergencySavedMinor: bigint;
  emergencySavedDecimal: string;
  averageMonthlyExpenseMinor: bigint;
  averageMonthlyExpenseDecimal: string;
  monthsCovered: number | null;
  activeMonthsUsed: number;
}

export interface LeftoverGoalAllocation {
  goalId: string;
  goalName: string;
  percentage: number;
  amountMinor: bigint;
  amountDecimal: string;
}

function parseIsoDateParts(dateStr: string): [number, number, number] {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}

export function computeMonthsRemaining(
  todayDate: string,
  targetDate: string | null
): number | null {
  if (!targetDate) return null;
  const cleanTarget = targetDate.slice(0, 10);
  if (cleanTarget <= todayDate) return 1;

  const [ty, tm, td] = parseIsoDateParts(todayDate);
  const [gy, gm, gd] = parseIsoDateParts(cleanTarget);
  const diffMonths = (gy - ty) * 12 + (gm - tm) + (gd > td ? 1 : 0);
  return Math.max(1, diffMonths);
}

export function computeGoalProgress(
  goal: SavingsGoalRecord,
  todayDate: string,
  currency = "INR"
): GoalProgressSummary {
  const targetMinor = parseDecimalMoneyToMinor(String(goal.target_amount), currency);
  const savedMinor = parseDecimalMoneyToMinor(String(goal.current_amount), currency);
  const remainingMinor =
    targetMinor > savedMinor ? subtractMinor(targetMinor, savedMinor) : BigInt(0);

  const rawTenths =
    targetMinor > BigInt(0) ? Number((savedMinor * BigInt(1000)) / targetMinor) : 0;
  const progressPct = Math.min(100, Math.max(0, Math.round(rawTenths) / 10));
  const isCompleted = remainingMinor === BigInt(0) && targetMinor > BigInt(0);

  const cleanTargetDate = goal.target_date ? goal.target_date.slice(0, 10) : null;
  const isPastDue = Boolean(
    !isCompleted && cleanTargetDate && cleanTargetDate < todayDate
  );

  const monthsRemaining = computeMonthsRemaining(todayDate, cleanTargetDate);
  let monthlyNeededMinor: bigint | null = null;
  if (monthsRemaining !== null) {
    if (remainingMinor === BigInt(0)) {
      monthlyNeededMinor = BigInt(0);
    } else {
      const m = BigInt(monthsRemaining);
      monthlyNeededMinor = (remainingMinor + m - BigInt(1)) / m;
    }
  }

  return {
    goal,
    targetMinor,
    targetDecimal: minorToDecimalString(targetMinor, currency),
    savedMinor,
    savedDecimal: minorToDecimalString(savedMinor, currency),
    remainingMinor,
    remainingDecimal: minorToDecimalString(remainingMinor, currency),
    progressPct,
    monthsRemaining,
    monthlyNeededMinor,
    monthlyNeededDecimal:
      monthlyNeededMinor !== null
        ? minorToDecimalString(monthlyNeededMinor, currency)
        : null,
    isCompleted,
    isPastDue,
  };
}

/**
 * Computes average monthly expenses (ignoring 'goal_transfer') across up to 6
 * recent active months and derives how many months the Emergency Fund goal covers.
 */
export function computeEmergencyFundCoverage({
  goals,
  transactions,
  summaryCache,
  todayDate,
  currency = "INR",
}: {
  goals: SavingsGoalRecord[];
  transactions: LocalTransaction[];
  summaryCache?: LocalSummaryCache | null;
  todayDate: string;
  currency?: string;
}): EmergencyFundCoverage {
  const currentMonthKey = todayDate.slice(0, 7);
  const activeEmergencyGoals = goals.filter(
    (g) => !g.is_archived && g.goal_type === "emergency_fund"
  );

  let emergencySavedMinor = BigInt(0);
  for (const g of activeEmergencyGoals) {
    emergencySavedMinor = addMinor(
      emergencySavedMinor,
      parseDecimalMoneyToMinor(String(g.current_amount), currency)
    );
  }

  const monthExpenseTotals: bigint[] = [];
  if (summaryCache && summaryCache.monthly.length > 0) {
    const eligible = summaryCache.monthly
      .filter((m) => m.month_key <= currentMonthKey)
      .sort((a, b) => b.month_key.localeCompare(a.month_key))
      .slice(0, 6);
    for (const row of eligible) {
      const out = parseDecimalMoneyToMinor(String(row.total_out), currency);
      if (out > BigInt(0)) monthExpenseTotals.push(out);
    }
  } else {
    const map = new Map<string, bigint>();
    for (const tx of transactions) {
      if (tx.deleted_at || tx.type !== "expense") continue;
      const mKey = tx.tx_date.slice(0, 7);
      if (mKey > currentMonthKey) continue;
      const minor = parseDecimalMoneyToMinor(
        String(tx.amount),
        tx.currency || currency
      );
      map.set(mKey, addMinor(map.get(mKey) ?? BigInt(0), minor));
    }
    const recentKeys = Array.from(map.keys())
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 6);
    for (const k of recentKeys) {
      const out = map.get(k) ?? BigInt(0);
      if (out > BigInt(0)) monthExpenseTotals.push(out);
    }
  }

  if (monthExpenseTotals.length === 0) {
    return {
      hasEmergencyGoal: activeEmergencyGoals.length > 0,
      emergencySavedMinor,
      emergencySavedDecimal: minorToDecimalString(emergencySavedMinor, currency),
      averageMonthlyExpenseMinor: BigInt(0),
      averageMonthlyExpenseDecimal: minorToDecimalString(BigInt(0), currency),
      monthsCovered: null,
      activeMonthsUsed: 0,
    };
  }

  const totalAcrossMonths = monthExpenseTotals.reduce(
    (acc, v) => addMinor(acc, v),
    BigInt(0)
  );
  const averageMonthlyExpenseMinor =
    totalAcrossMonths / BigInt(monthExpenseTotals.length);

  const monthsCovered =
    averageMonthlyExpenseMinor > BigInt(0)
      ? Math.round(
          Number((emergencySavedMinor * BigInt(10)) / averageMonthlyExpenseMinor)
        ) / 10
      : null;

  return {
    hasEmergencyGoal: activeEmergencyGoals.length > 0,
    emergencySavedMinor,
    emergencySavedDecimal: minorToDecimalString(emergencySavedMinor, currency),
    averageMonthlyExpenseMinor,
    averageMonthlyExpenseDecimal: minorToDecimalString(
      averageMonthlyExpenseMinor,
      currency
    ),
    monthsCovered,
    activeMonthsUsed: monthExpenseTotals.length,
  };
}

/**
 * Splits a leftover balance across active goals using exact integer minor units
 * and deterministic largest-remainder rounding so paise/cents never drift.
 */
export function computeLeftoverSplitAllocation({
  totalLeftoverMinor,
  goals,
  percentageMap,
  currency = "INR",
}: {
  totalLeftoverMinor: bigint;
  goals: SavingsGoalRecord[];
  percentageMap: Record<string, number>;
  currency?: string;
}): {
  allocations: LeftoverGoalAllocation[];
  totalAllocatedMinor: bigint;
  totalAllocatedDecimal: string;
  totalPercentage: number;
} {
  if (totalLeftoverMinor <= BigInt(0)) {
    return {
      allocations: goals.map((g) => ({
        goalId: g.id,
        goalName: g.name,
        percentage: Math.max(0, Number(percentageMap[g.id] ?? 0)),
        amountMinor: BigInt(0),
        amountDecimal: minorToDecimalString(BigInt(0), currency),
      })),
      totalAllocatedMinor: BigInt(0),
      totalAllocatedDecimal: minorToDecimalString(BigInt(0), currency),
      totalPercentage: goals.reduce(
        (s, g) => s + Math.max(0, Number(percentageMap[g.id] ?? 0)),
        0
      ),
    };
  }

  const normalized = goals.map((g) => ({
    goal: g,
    pctBps: Math.max(0, Math.round(Number(percentageMap[g.id] ?? 0) * 100)),
    percentage: Math.max(0, Number(percentageMap[g.id] ?? 0)),
  }));

  const totalPctBps = Math.min(
    10000,
    normalized.reduce((acc, item) => acc + item.pctBps, 0)
  );
  const targetPoolMinor = (totalLeftoverMinor * BigInt(totalPctBps)) / BigInt(10000);

  const items = normalized.map((item) => {
    const numerator = totalLeftoverMinor * BigInt(item.pctBps);
    const base = numerator / BigInt(10000);
    const remainder = Number(numerator % BigInt(10000));
    return {
      goalId: item.goal.id,
      goalName: item.goal.name,
      percentage: item.percentage,
      amountMinor: base,
      remainder,
    };
  });

  const allocatedSoFar = items.reduce(
    (acc, i) => addMinor(acc, i.amountMinor),
    BigInt(0)
  );
  let missingMinor = Number(subtractMinor(targetPoolMinor, allocatedSoFar));

  if (missingMinor > 0) {
    const byRemainder = [...items].sort((a, b) => b.remainder - a.remainder);
    for (let idx = 0; idx < byRemainder.length && missingMinor > 0; idx += 1) {
      if (byRemainder[idx]!.percentage > 0) {
        byRemainder[idx]!.amountMinor = addMinor(
          byRemainder[idx]!.amountMinor,
          BigInt(1)
        );
        missingMinor -= 1;
      }
    }
  }

  const totalAllocatedMinor = items.reduce(
    (acc, i) => addMinor(acc, i.amountMinor),
    BigInt(0)
  );

  return {
    allocations: items.map((i) => ({
      goalId: i.goalId,
      goalName: i.goalName,
      percentage: i.percentage,
      amountMinor: i.amountMinor,
      amountDecimal: minorToDecimalString(i.amountMinor, currency),
    })),
    totalAllocatedMinor,
    totalAllocatedDecimal: minorToDecimalString(totalAllocatedMinor, currency),
    totalPercentage: Math.round((totalPctBps / 100) * 100) / 100,
  };
}
