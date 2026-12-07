import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  getLocalDateKeyInTimezone,
  localDateTimeToUtcIso,
} from "@/lib/datetime/timezone";
import { uuidSchema } from "@/lib/validation/phase1";
import { plannedExpensePatchSchema } from "@/lib/validation/phase4";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = plannedExpensePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("planned_expenses")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json(
      { error: "Planned expense not found" },
      { status: fetchErr ? 500 : 404 }
    );
  }

  const { create_transaction, category_id, ...fields } = parsed.data;
  const updates: Record<string, unknown> = {
    ...fields,
    updated_at: new Date().toISOString(),
  };

  let createdTransaction: Record<string, unknown> | null = null;
  if (
    create_transaction &&
    fields.status === "completed" &&
    !existing.linked_transaction_id
  ) {
    const { data: settings } = await supabase
      .from("settings")
      .select("currency, timezone")
      .eq("user_id", user.id)
      .maybeSingle();
    const currency = settings?.currency ?? APP_CONFIG.defaultCurrency;
    const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
    const todayDate = getLocalDateKeyInTimezone(new Date(), timezone);

    const { data: tx } = await supabase
      .from("transactions")
      .insert({
        user_id: user.id,
        household_id: null,
        category_id: category_id ?? null,
        type: "expense",
        amount: fields.amount ?? existing.amount,
        currency,
        item: fields.name ?? existing.name,
        note: fields.notes ?? existing.notes ?? null,
        tx_date: todayDate,
        tx_at: localDateTimeToUtcIso(todayDate, "12:00", timezone),
        need_want: null,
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

  const { data, error } = await supabase
    .from("planned_expenses")
    .update(updates)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Unable to update planned expense" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    plannedExpense: data,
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
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const { error } = await supabase
    .from("planned_expenses")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json(
      { error: "Unable to delete planned expense" },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
