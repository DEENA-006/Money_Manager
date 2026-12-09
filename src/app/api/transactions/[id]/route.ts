import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { transactionPatchSchema, uuidSchema } from "@/lib/validation/phase1";
import { localDateTimeToUtcIso } from "@/lib/datetime/timezone";
import { evaluateUserBudgetAlerts } from "@/lib/decisions/due-reminders";
import { evaluateUserUnusualSpendingAlerts } from "@/lib/alerts/unusual-spending";
import { APP_CONFIG } from "@/config/app";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid transaction id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = transactionPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid transaction update" }, { status: 400 });
  }

  const { data: existing, error: fetchError } = await supabase
    .from("transactions")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Transaction not found" },
      { status: fetchError ? 500 : 404 }
    );
  }

  // Last-write-wins check when client provides updated_at
  if (
    parsed.data.updated_at &&
    new Date(existing.updated_at).getTime() > new Date(parsed.data.updated_at).getTime()
  ) {
    return NextResponse.json({
      transaction: existing,
      conflict: "server_newer",
    });
  }

  const { goal_id, ...rest } = parsed.data;
  const updates: Record<string, unknown> = {
    ...rest,
    ...(goal_id ? { goal_id } : {}),
  };
  if (parsed.data.tx_date && !parsed.data.tx_at) {
    const { data: userSettings } = await supabase
      .from("settings")
      .select("timezone")
      .eq("user_id", user.id)
      .maybeSingle();
    updates.tx_at = localDateTimeToUtcIso(
      parsed.data.tx_date,
      "12:00",
      userSettings?.timezone ?? APP_CONFIG.defaultTimezone
    );
  }
  if (parsed.data.type && parsed.data.type !== "expense") {
    updates.need_want = null;
  }
  updates.updated_at = parsed.data.updated_at ?? new Date().toISOString();

  const { data: updated, error: updateError } = await supabase
    .from("transactions")
    .update(updates)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError) {
    return NextResponse.json(
      { error: "Unable to update transaction" },
      { status: 500 }
    );
  }

  if (updated.type === "expense") {
    await Promise.all([
      evaluateUserBudgetAlerts(supabase, user.id, new Date()).catch(() => {}),
      evaluateUserUnusualSpendingAlerts(
        supabase,
        user.id,
        new Date(),
        null,
        updated.tx_date
      ).catch(() => {}),
    ]);
  }

  return NextResponse.json({ transaction: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid transaction id" }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from("transactions")
    .update({ deleted_at: nowIso, updated_at: nowIso })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json(
      { error: "Unable to delete transaction" },
      { status: error ? 500 : 404 }
    );
  }

  return NextResponse.json({ transaction: data });
}
