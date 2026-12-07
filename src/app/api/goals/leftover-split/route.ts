import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  getLocalDateKeyInTimezone,
  localDateTimeToUtcIso,
} from "@/lib/datetime/timezone";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
} from "@/lib/money/amount";
import { computeLeftoverSplitAllocation } from "@/lib/decisions/goals";
import type { SavingsGoalRecord } from "@/lib/decisions/types";
import { leftoverSplitApplySchema } from "@/lib/validation/phase4";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = leftoverSplitApplySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid leftover split",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const [{ data: goalsData, error: goalsErr }, { data: settings }] = await Promise.all([
    supabase
      .from("savings_goals")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_archived", false),
    supabase
      .from("settings")
      .select("currency, timezone")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (goalsErr) {
    return NextResponse.json({ error: "Unable to load goals" }, { status: 500 });
  }

  const goals = (goalsData ?? []) as SavingsGoalRecord[];
  const currency = settings?.currency ?? APP_CONFIG.defaultCurrency;
  const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const txDate = parsed.data.tx_date ?? getLocalDateKeyInTimezone(new Date(), timezone);

  const pctMap: Record<string, number> = {};
  for (const row of parsed.data.allocations) {
    pctMap[row.goal_id] = row.percentage;
  }

  const targetGoals = goals.filter((g) => Object.hasOwn(pctMap, g.id));
  if (targetGoals.length === 0) {
    return NextResponse.json({ error: "No matching goals found" }, { status: 400 });
  }

  const totalMinor = parseDecimalMoneyToMinor(parsed.data.total_amount, currency);
  const split = computeLeftoverSplitAllocation({
    totalLeftoverMinor: totalMinor,
    goals: targetGoals,
    percentageMap: pctMap,
    currency,
  });

  const createdTransactions: Record<string, unknown>[] = [];
  const updatedGoals: Record<string, unknown>[] = [];
  const nowIso = new Date().toISOString();

  for (const alloc of split.allocations) {
    const goal = targetGoals.find((g) => g.id === alloc.goalId);
    if (!goal) continue;

    // Persist updated percentage even if amount is 0, and transfer if amount > 0
    if (alloc.amountMinor > BigInt(0)) {
      const { data: tx } = await supabase
        .from("transactions")
        .insert({
          user_id: user.id,
          household_id: goal.household_id ?? null,
          category_id: null,
          goal_id: goal.id,
          type: "goal_transfer",
          amount: alloc.amountDecimal,
          currency,
          item: goal.name,
          note: "Month-end leftover split",
          tx_date: txDate,
          tx_at: localDateTimeToUtcIso(txDate, "12:00", timezone),
          need_want: null,
          is_private: Boolean(goal.is_private),
          source: "manual",
          client_tx_id: randomUUID(),
        })
        .select("*")
        .single();

      if (tx) createdTransactions.push(tx);
    }

    const nextSavedMinor = addMinor(
      parseDecimalMoneyToMinor(String(goal.current_amount), currency),
      alloc.amountMinor
    );

    const { data: updGoal } = await supabase
      .from("savings_goals")
      .update({
        current_amount: minorToDecimalString(nextSavedMinor, currency),
        leftover_split_pct: alloc.percentage,
        updated_at: nowIso,
      })
      .eq("id", goal.id)
      .eq("user_id", user.id)
      .select("*")
      .single();

    if (updGoal) updatedGoals.push(updGoal);
  }

  return NextResponse.json({
    goals: updatedGoals,
    transactions: createdTransactions,
    totalAllocated: split.totalAllocatedDecimal,
  });
}
