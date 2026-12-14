import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { localDateTimeToUtcIso } from "@/lib/datetime/timezone";
import { evaluateUserBudgetAlerts } from "@/lib/decisions/due-reminders";
import { evaluateUserUnusualSpendingAlerts } from "@/lib/alerts/unusual-spending";
import { normalizeMerchantKey } from "@/lib/import/upi-parser";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import { normalizeDuplicateItem } from "@/lib/offline/sync";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { importCommitBatchSchema } from "@/lib/validation/phase5";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "import_commit", 20, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = importCommitBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid import payload",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const { data: userSettings } = await supabase
    .from("settings")
    .select("currency, timezone, active_household_id")
    .eq("user_id", user.id)
    .maybeSingle();

  const currency = userSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const timezone = userSettings?.timezone ?? APP_CONFIG.defaultTimezone;

  const dates = input.rows.map((r) => r.tx_date).sort();
  const minDate = dates[0]!;
  const maxDate = dates[dates.length - 1]!;

  const { data: existingRows, error: existingErr } = await supabase
    .from("transactions")
    .select("tx_date, amount, currency, item")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .gte("tx_date", minDate)
    .lte("tx_date", maxDate);

  if (existingErr) {
    return NextResponse.json(
      { error: "Unable to verify duplicates before import" },
      { status: 500 }
    );
  }

  const seenKeys = new Set<string>();
  for (const row of existingRows ?? []) {
    try {
      const minor = parseDecimalMoneyToMinor(
        String(row.amount),
        row.currency || currency
      );
      seenKeys.add(
        `${row.tx_date}|${minor.toString()}|${normalizeDuplicateItem(row.item)}`
      );
    } catch {
      // Ignore malformed historical rows
    }
  }

  const rowsToInsert: typeof input.rows = [];
  let serverSkipped = 0;

  for (const row of input.rows) {
    try {
      const minor = parseDecimalMoneyToMinor(row.amount, currency);
      const key = `${row.tx_date}|${minor.toString()}|${normalizeDuplicateItem(row.item)}`;
      if (seenKeys.has(key)) {
        serverSkipped += 1;
        continue;
      }
      seenKeys.add(key);
      rowsToInsert.push(row);
    } catch {
      serverSkipped += 1;
    }
  }

  const totalSkipped = input.skipped_count + serverSkipped;
  if (rowsToInsert.length === 0) {
    return NextResponse.json({
      batch: null,
      transactions: [],
      added: 0,
      skipped: totalSkipped,
      needsReview: input.needs_review_count,
    });
  }

  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const { data: batch, error: batchError } = await supabase
    .from("import_batches")
    .insert({
      user_id: user.id,
      source: input.source,
      file_name: input.file_name,
      added_count: rowsToInsert.length,
      skipped_count: totalSkipped,
      needs_review_count: input.needs_review_count,
      expires_at: expiresAtIso,
      created_at: nowIso,
    })
    .select("*")
    .single();

  if (batchError || !batch) {
    return NextResponse.json(
      { error: "Unable to create import batch" },
      { status: 500 }
    );
  }

  const txRecords = rowsToInsert.map((r) => ({
    user_id: user.id,
    household_id: userSettings?.active_household_id ?? null,
    category_id: r.category_id ?? null,
    import_batch_id: batch.id,
    type: r.type,
    amount: r.amount,
    currency,
    item: r.item,
    note: r.note ?? null,
    tx_date: r.tx_date,
    tx_at: localDateTimeToUtcIso(r.tx_date, "12:00", timezone),
    need_want: r.type === "expense" ? (r.need_want ?? null) : null,
    is_private: false,
    source: "import" as const,
    client_tx_id: crypto.randomUUID(),
    updated_at: nowIso,
  }));

  const { data: insertedTxs, error: txInsertErr } = await supabase
    .from("transactions")
    .insert(txRecords)
    .select("*");

  if (txInsertErr || !insertedTxs) {
    await supabase.from("import_batches").delete().eq("id", batch.id);
    return NextResponse.json(
      { error: "Unable to save imported transactions" },
      { status: 500 }
    );
  }

  if (input.save_merchant_mappings) {
    const mappingByComposite = new Map<
      string,
      {
        user_id: string;
        normalized_merchant: string;
        category_id: string;
        type: "income" | "expense";
        updated_at: string;
      }
    >();
    for (const r of rowsToInsert) {
      if (!r.category_id) continue;
      const keySource = r.merchant_key || r.item;
      const normalized = normalizeMerchantKey(keySource);
      if (!normalized) continue;
      mappingByComposite.set(`${r.type}:${normalized}`, {
        user_id: user.id,
        normalized_merchant: normalized,
        category_id: r.category_id,
        type: r.type,
        updated_at: nowIso,
      });
    }
    if (mappingByComposite.size > 0) {
      await supabase
        .from("merchant_category_mappings")
        .upsert(Array.from(mappingByComposite.values()), {
          onConflict: "user_id,normalized_merchant,type",
        });
    }
  }

  if (insertedTxs.some((tx) => tx.type === "expense")) {
    await Promise.all([
      evaluateUserBudgetAlerts(supabase, user.id, new Date()).catch(() => {}),
      evaluateUserUnusualSpendingAlerts(supabase, user.id, new Date()).catch(() => {}),
    ]);
  }

  return NextResponse.json(
    {
      batch,
      transactions: insertedTxs,
      added: insertedTxs.length,
      skipped: totalSkipped,
      needsReview: input.needs_review_count,
    },
    { status: 201 }
  );
}
