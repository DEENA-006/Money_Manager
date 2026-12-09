import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { syncBatchSchema } from "@/lib/validation/phase1";
import { localDateTimeToUtcIso } from "@/lib/datetime/timezone";
import { evaluateUserBudgetAlerts } from "@/lib/decisions/due-reminders";
import { evaluateUserUnusualSpendingAlerts } from "@/lib/alerts/unusual-spending";
import { APP_CONFIG } from "@/config/app";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = syncBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid sync batch" }, { status: 400 });
  }

  const { data: userSettings } = await supabase
    .from("settings")
    .select("currency, timezone")
    .eq("user_id", user.id)
    .maybeSingle();

  const defaultCurrency = userSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const userTimezone = userSettings?.timezone ?? APP_CONFIG.defaultTimezone;

  const appliedTransactions: Record<string, unknown>[] = [];
  const syncedRecordKeys: string[] = [];

  for (const op of parsed.data.operations) {
    if (op.entity === "daily_log") {
      if (op.op === "upsert") {
        const { error } = await supabase.from("daily_logs").upsert(
          {
            user_id: user.id,
            log_date: op.payload.log_date,
            status: op.payload.status,
            updated_at: op.client_updated_at,
          },
          { onConflict: "user_id,log_date" }
        );
        if (!error) {
          syncedRecordKeys.push(`${op.entity}:${op.record_id}`);
        }
      } else {
        const { error } = await supabase
          .from("daily_logs")
          .delete()
          .eq("user_id", user.id)
          .eq("log_date", op.payload.log_date);
        if (!error) {
          syncedRecordKeys.push(`${op.entity}:${op.record_id}`);
        }
      }
      continue;
    }

    // Transaction sync with idempotent client_tx_id + last-write-wins (updated_at)
    const { data: existing } = await supabase
      .from("transactions")
      .select("*")
      .eq("user_id", user.id)
      .eq("client_tx_id", op.client_tx_id)
      .maybeSingle();

    if (existing) {
      const serverUpdated = new Date(existing.updated_at).getTime();
      const clientUpdated = new Date(op.client_updated_at).getTime();

      if (serverUpdated > clientUpdated) {
        // Server is newer -> keep server copy and instruct client to update local Dexie
        appliedTransactions.push(existing);
        syncedRecordKeys.push(`${op.entity}:${op.record_id}`);
        continue;
      }

      const nextDeletedAt =
        op.op === "delete"
          ? (op.payload.deleted_at ?? op.client_updated_at)
          : (op.payload.deleted_at ?? null);

      const { data: updated, error: updateError } = await supabase
        .from("transactions")
        .update({
          household_id: op.payload.household_id ?? null,
          category_id: op.payload.category_id ?? null,
          ...(op.payload.goal_id ? { goal_id: op.payload.goal_id } : {}),
          type: op.payload.type,
          amount: op.payload.amount,
          currency: op.payload.currency ?? defaultCurrency,
          item: op.payload.item ?? null,
          note: op.payload.note ?? null,
          tx_date: op.payload.tx_date,
          tx_at:
            op.payload.tx_at ??
            localDateTimeToUtcIso(op.payload.tx_date, "12:00", userTimezone),
          need_want:
            op.payload.type === "expense" ? (op.payload.need_want ?? null) : null,
          is_private: Boolean(op.payload.is_private),
          deleted_at: nextDeletedAt,
          updated_at: op.client_updated_at,
        })
        .eq("id", existing.id)
        .eq("user_id", user.id)
        .select("*")
        .single();

      if (!updateError && updated) {
        appliedTransactions.push(updated);
        syncedRecordKeys.push(`${op.entity}:${op.record_id}`);
      }
      continue;
    }

    // Insert new offline transaction idempotently
    const { data: inserted, error: insertError } = await supabase
      .from("transactions")
      .insert({
        id: op.payload.id ?? op.record_id,
        user_id: user.id,
        household_id: op.payload.household_id ?? null,
        category_id: op.payload.category_id ?? null,
        ...(op.payload.goal_id ? { goal_id: op.payload.goal_id } : {}),
        ...(op.payload.import_batch_id
          ? { import_batch_id: op.payload.import_batch_id }
          : {}),
        type: op.payload.type,
        amount: op.payload.amount,
        currency: op.payload.currency ?? defaultCurrency,
        item: op.payload.item ?? null,
        note: op.payload.note ?? null,
        tx_date: op.payload.tx_date,
        tx_at:
          op.payload.tx_at ??
          localDateTimeToUtcIso(op.payload.tx_date, "12:00", userTimezone),
        need_want:
          op.payload.type === "expense" ? (op.payload.need_want ?? null) : null,
        is_private: Boolean(op.payload.is_private),
        source: op.payload.source ?? "manual",
        client_tx_id: op.client_tx_id,
        deleted_at:
          op.op === "delete" ? (op.payload.deleted_at ?? op.client_updated_at) : null,
        updated_at: op.client_updated_at,
      })
      .select("*")
      .single();

    if (!insertError && inserted) {
      appliedTransactions.push(inserted);
      syncedRecordKeys.push(`${op.entity}:${op.record_id}`);
    }
  }

  if (appliedTransactions.some((tx) => tx.type === "expense")) {
    await Promise.all([
      evaluateUserBudgetAlerts(supabase, user.id, new Date()).catch(() => {}),
      evaluateUserUnusualSpendingAlerts(supabase, user.id, new Date()).catch(() => {}),
    ]);
  }

  return NextResponse.json({
    appliedTransactions,
    syncedRecordKeys,
  });
}
