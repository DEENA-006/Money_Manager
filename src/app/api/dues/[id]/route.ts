import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  getLocalDateKeyInTimezone,
  localDateTimeToUtcIso,
} from "@/lib/datetime/timezone";
import { advanceDateByRepeatRule } from "@/lib/decisions/loans";
import type { BillDueRecord, DueRepeatRule } from "@/lib/decisions/types";
import { uuidSchema } from "@/lib/validation/phase1";
import { billDuePatchSchema } from "@/lib/validation/phase4";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid due id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = billDuePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid due update" }, { status: 400 });
  }

  const [{ data: existingRaw, error: fetchErr }, { data: settings }] =
    await Promise.all([
      supabase
        .from("bills_dues")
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
      { error: "Bill/due not found" },
      { status: fetchErr ? 500 : 404 }
    );
  }

  const existing = existingRaw as BillDueRecord;
  const currency = settings?.currency ?? APP_CONFIG.defaultCurrency;
  const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const todayDate = getLocalDateKeyInTimezone(new Date(), timezone);

  const { mark_paid, create_expense, ...fields } = parsed.data;
  const nowIso = new Date().toISOString();
  const updates: Record<string, unknown> = {
    ...fields,
    updated_at: nowIso,
  };

  let createdTransaction: Record<string, unknown> | null = null;
  if (mark_paid) {
    const effectiveRule = (fields.repeat_rule ?? existing.repeat_rule) as DueRepeatRule;
    const effectiveDueDate = fields.due_date ?? existing.due_date;
    const effectiveAmount = fields.amount ?? String(existing.amount);
    const effectiveName = fields.name ?? existing.name;
    const effectiveCatId =
      fields.category_id !== undefined ? fields.category_id : existing.category_id;

    if (create_expense) {
      const { data: tx } = await supabase
        .from("transactions")
        .insert({
          user_id: user.id,
          household_id: null,
          category_id: effectiveCatId ?? null,
          type: "expense",
          amount: effectiveAmount,
          currency,
          item: effectiveName,
          note: fields.notes ?? existing.notes ?? "Bill / due paid",
          tx_date: todayDate,
          tx_at: localDateTimeToUtcIso(todayDate, "12:00", timezone),
          need_want: "need",
          is_private: false,
          source: "manual",
          client_tx_id: randomUUID(),
        })
        .select("*")
        .single();

      if (tx) {
        createdTransaction = tx;
        updates.linked_transaction_id = tx.id;
      }
    }

    updates.paid_at = nowIso;
    const nextDate = advanceDateByRepeatRule(effectiveDueDate, effectiveRule);
    if (nextDate) {
      updates.due_date = nextDate;
      updates.status = "upcoming";
    } else {
      updates.status = "paid";
    }
  }

  const { data: updated, error: updErr } = await supabase
    .from("bills_dues")
    .update(updates)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updErr) {
    return NextResponse.json({ error: "Unable to update bill/due" }, { status: 500 });
  }

  return NextResponse.json({
    billDue: updated,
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
    return NextResponse.json({ error: "Invalid due id" }, { status: 400 });
  }

  const { error } = await supabase
    .from("bills_dues")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: "Unable to delete bill/due" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
