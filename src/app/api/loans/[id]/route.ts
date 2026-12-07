import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  getLocalDateKeyInTimezone,
  localDateTimeToUtcIso,
} from "@/lib/datetime/timezone";
import { advanceDateByRepeatRule } from "@/lib/decisions/loans";
import type { DueRepeatRule, LoanRecord } from "@/lib/decisions/types";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
} from "@/lib/money/amount";
import { uuidSchema } from "@/lib/validation/phase1";
import { loanPatchSchema } from "@/lib/validation/phase4";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid loan id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = loanPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid loan update" }, { status: 400 });
  }

  const [{ data: existingRaw, error: fetchErr }, { data: settings }] =
    await Promise.all([
      supabase
        .from("loans")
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

  if (fetchErr || !existingRaw) {
    return NextResponse.json(
      { error: "Loan not found" },
      { status: fetchErr ? 500 : 404 }
    );
  }

  const existing = existingRaw as LoanRecord;
  const currency = settings?.currency ?? APP_CONFIG.defaultCurrency;
  const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const todayDate = getLocalDateKeyInTimezone(new Date(), timezone);

  const {
    rate_change_date,
    rate_change_note,
    payment_amount,
    create_expense,
    ...fields
  } = parsed.data;

  const updates: Record<string, unknown> = {
    ...fields,
    updated_at: new Date().toISOString(),
  };

  // Track interest rate change history automatically
  if (
    fields.annual_interest_rate !== undefined &&
    Number(fields.annual_interest_rate) !== Number(existing.annual_interest_rate)
  ) {
    await supabase.from("loan_rate_changes").insert({
      loan_id: existing.id,
      user_id: user.id,
      previous_rate: Number(existing.annual_interest_rate),
      new_rate: Number(fields.annual_interest_rate),
      effective_date: rate_change_date ?? todayDate,
      note: rate_change_note ?? null,
    });
  }

  let createdTransaction: Record<string, unknown> | null = null;
  if (payment_amount) {
    const prevPaidMinor = parseDecimalMoneyToMinor(
      String(existing.paid_amount),
      currency
    );
    const payMinor = parseDecimalMoneyToMinor(payment_amount, currency);
    const nextPaidMinor = addMinor(prevPaidMinor, payMinor);
    const principalMinor = parseDecimalMoneyToMinor(
      fields.principal_amount ?? String(existing.principal_amount),
      currency
    );
    updates.paid_amount = minorToDecimalString(nextPaidMinor, currency);

    if (nextPaidMinor >= principalMinor) {
      updates.status = "closed";
    } else if (existing.due_date) {
      const rule = (fields.repeat_rule ?? existing.repeat_rule) as DueRepeatRule;
      const nextDue = advanceDateByRepeatRule(existing.due_date, rule);
      if (nextDue) {
        updates.due_date = nextDue;
      }
    }

    if (create_expense) {
      const { data: tx } = await supabase
        .from("transactions")
        .insert({
          user_id: user.id,
          household_id: null,
          category_id: null,
          type: "expense",
          amount: payment_amount,
          currency,
          item: `${existing.name} (${existing.lender})`,
          note: "Loan / EMI payment",
          tx_date: todayDate,
          tx_at: localDateTimeToUtcIso(todayDate, "12:00", timezone),
          need_want: "need",
          is_private: false,
          source: "manual",
          client_tx_id: randomUUID(),
        })
        .select("*")
        .single();
      if (tx) createdTransaction = tx;
    }
  }

  const { data: updated, error: updErr } = await supabase
    .from("loans")
    .update(updates)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updErr) {
    return NextResponse.json({ error: "Unable to update loan" }, { status: 500 });
  }

  const { data: rateChanges } = await supabase
    .from("loan_rate_changes")
    .select("*")
    .eq("loan_id", id)
    .eq("user_id", user.id)
    .order("effective_date", { ascending: false })
    .order("created_at", { ascending: false });

  return NextResponse.json({
    loan: { ...(updated as LoanRecord), rate_changes: rateChanges ?? [] },
    transaction: createdTransaction,
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid loan id" }, { status: 400 });
  }

  const { error } = await supabase
    .from("loans")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: "Unable to delete loan" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
