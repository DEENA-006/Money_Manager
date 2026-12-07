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
import { uuidSchema } from "@/lib/validation/phase1";
import { goalContributionSchema } from "@/lib/validation/phase4";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid goal id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = goalContributionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid contribution input" }, { status: 400 });
  }

  const [{ data: goal, error: goalErr }, { data: settings }] = await Promise.all([
    supabase
      .from("savings_goals")
      .select("*")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("settings")
      .select("currency, timezone")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (goalErr || !goal) {
    return NextResponse.json(
      { error: "Goal not found" },
      { status: goalErr ? 500 : 404 }
    );
  }

  const currency = settings?.currency ?? APP_CONFIG.defaultCurrency;
  const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const txDate = parsed.data.tx_date ?? getLocalDateKeyInTimezone(new Date(), timezone);
  const clientTxId = parsed.data.client_tx_id ?? randomUUID();

  // 1. Record as type 'goal_transfer' so it never double-counts as an expense
  const { data: tx, error: txErr } = await supabase
    .from("transactions")
    .insert({
      user_id: user.id,
      household_id: goal.household_id ?? null,
      category_id: null,
      goal_id: goal.id,
      type: "goal_transfer",
      amount: parsed.data.amount,
      currency,
      item: goal.name,
      note: parsed.data.note ?? null,
      tx_date: txDate,
      tx_at: localDateTimeToUtcIso(txDate, "12:00", timezone),
      need_want: null,
      is_private: Boolean(goal.is_private),
      source: "manual",
      client_tx_id: clientTxId,
    })
    .select("*")
    .single();

  if (txErr) {
    return NextResponse.json(
      { error: "Unable to record goal contribution" },
      { status: 500 }
    );
  }

  // 2. Increment saved balance using exact minor units
  const currentMinor = parseDecimalMoneyToMinor(String(goal.current_amount), currency);
  const deltaMinor = parseDecimalMoneyToMinor(parsed.data.amount, currency);
  const nextCurrentAmount = minorToDecimalString(
    addMinor(currentMinor, deltaMinor),
    currency
  );

  const { data: updatedGoal, error: updErr } = await supabase
    .from("savings_goals")
    .update({
      current_amount: nextCurrentAmount,
      updated_at: new Date().toISOString(),
    })
    .eq("id", goal.id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updErr) {
    return NextResponse.json(
      { error: "Unable to update goal saved amount" },
      { status: 500 }
    );
  }

  return NextResponse.json({ goal: updatedGoal, transaction: tx }, { status: 201 });
}
