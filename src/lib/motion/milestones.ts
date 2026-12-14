import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import type { SavingsGoalRecord } from "@/lib/decisions/types";

export const CELEBRATED_MILESTONES_PREFIX = "mm_celebrated_milestones:";

export type MilestoneEvent =
  | { kind: "goal_reached"; id: string; name: string }
  | { kind: "savings_target"; monthKey: string }
  | { kind: "streak"; days: 7 | 30 | 100 }
  | { kind: "under_budget"; monthKey: string }
  | { kind: "import_success"; batchId: string; count: number };

export function milestoneStorageKey(milestone: MilestoneEvent): string {
  switch (milestone.kind) {
    case "goal_reached":
      return `goal_reached:${milestone.id}`;
    case "savings_target":
      return `savings_target:${milestone.monthKey}`;
    case "streak":
      return `streak:${milestone.days}`;
    case "under_budget":
      return `under_budget:${milestone.monthKey}`;
    case "import_success":
      return `import_success:${milestone.batchId}`;
  }
}

function readCelebratedSet(userId: string): Set<string> {
  if (typeof window === "undefined" || !userId) return new Set();
  try {
    const raw = window.localStorage.getItem(`${CELEBRATED_MILESTONES_PREFIX}${userId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeCelebratedSet(userId: string, set: Set<string>): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.localStorage.setItem(
      `${CELEBRATED_MILESTONES_PREFIX}${userId}`,
      JSON.stringify(Array.from(set))
    );
  } catch {
    // Storage quota or privacy mode fallback: ignore silently
  }
}

export function hasCelebratedMilestone(
  userId: string,
  milestone: MilestoneEvent
): boolean {
  return readCelebratedSet(userId).has(milestoneStorageKey(milestone));
}

export function markMilestoneCelebrated(
  userId: string,
  milestone: MilestoneEvent
): void {
  const set = readCelebratedSet(userId);
  set.add(milestoneStorageKey(milestone));
  writeCelebratedSet(userId, set);
}

/**
 * Returns and atomically records the first uncelebrated milestone in `candidates`
 * so a celebrated milestone never repeats across page refreshes or strict effects.
 */
export function claimNextUncelebratedMilestone(
  userId: string,
  candidates: MilestoneEvent[]
): MilestoneEvent | null {
  if (!userId || candidates.length === 0) return null;
  const set = readCelebratedSet(userId);
  for (const item of candidates) {
    const key = milestoneStorageKey(item);
    if (!set.has(key)) {
      set.add(key);
      writeCelebratedSet(userId, set);
      return item;
    }
  }
  return null;
}

export function evaluateGoalReachedMilestone(
  goals: SavingsGoalRecord[],
  currency: string
): MilestoneEvent | null {
  for (const g of goals) {
    if (g.is_archived) continue;
    try {
      const target = parseDecimalMoneyToMinor(String(g.target_amount), currency);
      const current = parseDecimalMoneyToMinor(String(g.current_amount), currency);
      if (target > BigInt(0) && current >= target) {
        return { kind: "goal_reached", id: g.id, name: g.name };
      }
    } catch {
      continue;
    }
  }
  return null;
}

export function evaluateSavingsTargetMilestone({
  monthKey,
  netMinor,
  monthlySavingsGoal,
  currency,
}: {
  monthKey: string;
  netMinor: bigint;
  monthlySavingsGoal: string | number | null | undefined;
  currency: string;
}): MilestoneEvent | null {
  if (!monthlySavingsGoal) return null;
  try {
    const goalMinor = parseDecimalMoneyToMinor(String(monthlySavingsGoal), currency);
    if (goalMinor > BigInt(0) && netMinor >= goalMinor) {
      return { kind: "savings_target", monthKey };
    }
  } catch {
    return null;
  }
  return null;
}

export function evaluateStreakMilestone(currentStreak: number): MilestoneEvent | null {
  if (currentStreak >= 100) return { kind: "streak", days: 100 };
  if (currentStreak >= 30) return { kind: "streak", days: 30 };
  if (currentStreak >= 7) return { kind: "streak", days: 7 };
  return null;
}

export function evaluateUnderBudgetMilestone({
  prevMonthKey,
  prevMonthExpenseMinor,
  prevMonthBudgetsLimitMinor,
  anyCategoryOverBudget,
}: {
  prevMonthKey: string;
  prevMonthExpenseMinor: bigint;
  prevMonthBudgetsLimitMinor: bigint;
  anyCategoryOverBudget: boolean;
}): MilestoneEvent | null {
  if (
    prevMonthBudgetsLimitMinor > BigInt(0) &&
    prevMonthExpenseMinor > BigInt(0) &&
    !anyCategoryOverBudget &&
    prevMonthExpenseMinor <= prevMonthBudgetsLimitMinor
  ) {
    return { kind: "under_budget", monthKey: prevMonthKey };
  }
  return null;
}
