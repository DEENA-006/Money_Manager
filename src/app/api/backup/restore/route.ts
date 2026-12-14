import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { prepareBackupRestorePreview } from "@/lib/backup/backup";
import { localDateTimeToUtcIso } from "@/lib/datetime/timezone";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { backupRestoreCommitSchema } from "@/lib/validation/phase6";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "backup_restore", 10, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = backupRestoreCommitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid backup payload",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const [settingsRes, catsRes, txRes, scRes, budgetsRes, goalsRes] = await Promise.all([
    supabase
      .from("settings")
      .select("currency, timezone")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase.from("categories").select("*").eq("user_id", user.id),
    supabase
      .from("transactions")
      .select("*")
      .eq("user_id", user.id)
      .is("deleted_at", null),
    supabase
      .from("shortcuts")
      .select("*")
      .eq("user_id", user.id)
      .is("deleted_at", null),
    supabase.from("budgets").select("*").eq("user_id", user.id).eq("period", "monthly"),
    supabase
      .from("savings_goals")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_archived", false),
  ]);

  const currency = settingsRes.data?.currency ?? APP_CONFIG.defaultCurrency;
  const timezone = settingsRes.data?.timezone ?? APP_CONFIG.defaultTimezone;
  const existingCategories = (catsRes.data ?? []) as LocalCategory[];

  const preview = prepareBackupRestorePreview({
    backup: parsed.data.payload,
    existingTransactions: (txRes.data ?? []) as LocalTransaction[],
    existingCategories,
    existingShortcuts: (scRes.data ?? []) as LocalShortcut[],
    existingGoals: (goalsRes.data ?? []) as SavingsGoalRecord[],
    existingBudgets: (budgetsRes.data ?? []) as BudgetRecord[],
    currency,
  });

  const catLookup = new Map<string, string>();
  for (const c of existingCategories) {
    catLookup.set(c.id, c.id);
    catLookup.set(`${c.type}:${c.name.trim().toLowerCase()}`, c.id);
    if (c.system_key) catLookup.set(`sys:${c.system_key}`, c.id);
  }

  // Build map from backup category id -> target category name/type
  const backupCatById = new Map(
    parsed.data.payload.categories.filter((c) => c.id).map((c) => [c.id!, c])
  );

  let addedCategories = 0;
  if (preview.newCategories.length > 0) {
    const catRows = preview.newCategories.map((c) => ({
      user_id: user.id,
      name: c.name,
      is_custom_name: c.is_custom_name,
      icon: c.icon,
      type: c.type,
      is_hidden: c.is_hidden,
      sort_order: c.sort_order,
    }));
    const { data: insertedCats } = await supabase
      .from("categories")
      .insert(catRows)
      .select("*");
    addedCategories = insertedCats?.length ?? 0;
    for (const ic of insertedCats ?? []) {
      catLookup.set(ic.id, ic.id);
      catLookup.set(`${ic.type}:${String(ic.name).trim().toLowerCase()}`, ic.id);
    }
  }

  let addedGoals = 0;
  if (preview.newGoals.length > 0) {
    const goalRows = preview.newGoals.map((g) => ({
      user_id: user.id,
      household_id: null,
      name: g.name,
      goal_type: g.goal_type,
      target_amount: g.target_amount,
      current_amount: g.current_amount,
      target_date: g.target_date,
      leftover_split_pct: g.leftover_split_pct,
      is_private: g.is_private,
    }));
    const { data: insertedGoals } = await supabase
      .from("savings_goals")
      .insert(goalRows)
      .select("id");
    addedGoals = insertedGoals?.length ?? 0;
  }

  const resolveCategoryId = (
    rawCatId: string | null,
    rawCatName: string | null,
    txType: string
  ): string | null => {
    if (rawCatId && catLookup.has(rawCatId)) return catLookup.get(rawCatId)!;
    if (rawCatId && backupCatById.has(rawCatId)) {
      const bCat = backupCatById.get(rawCatId)!;
      if (bCat.system_key && catLookup.has(`sys:${bCat.system_key}`)) {
        return catLookup.get(`sys:${bCat.system_key}`)!;
      }
      const byName = catLookup.get(`${bCat.type}:${bCat.name.trim().toLowerCase()}`);
      if (byName) return byName;
    }
    if (rawCatName) {
      const lookupType = txType === "income" ? "income" : "expense";
      const found = catLookup.get(`${lookupType}:${rawCatName.trim().toLowerCase()}`);
      if (found) return found;
    }
    return null;
  };

  let addedBudgets = 0;
  if (preview.newBudgets.length > 0) {
    const budgetRows = preview.newBudgets.map((b) => ({
      user_id: user.id,
      household_id: null,
      category_id: resolveCategoryId(b.category_id, null, "expense"),
      amount: b.amount,
      period: "monthly" as const,
      alert_80_enabled: b.alert_80_enabled,
      alert_100_enabled: b.alert_100_enabled,
      is_private: b.is_private,
    }));
    const { data: insertedBudgets } = await supabase
      .from("budgets")
      .insert(budgetRows)
      .select("id");
    addedBudgets = insertedBudgets?.length ?? 0;
  }

  let addedShortcuts = 0;
  if (preview.newShortcuts.length > 0) {
    const scRows = preview.newShortcuts.map((s) => ({
      user_id: user.id,
      household_id: null,
      name: s.name,
      amount: s.amount,
      category_id: resolveCategoryId(s.category_id, null, s.type),
      type: s.type,
      need_want: s.need_want,
      is_private: s.is_private,
    }));
    const { data: insertedSc } = await supabase
      .from("shortcuts")
      .insert(scRows)
      .select("id");
    addedShortcuts = insertedSc?.length ?? 0;
  }

  let addedTransactions = 0;
  if (preview.newTransactions.length > 0) {
    const nowIso = new Date().toISOString();
    const txRows = preview.newTransactions.map((tx) => ({
      user_id: user.id,
      household_id: null,
      category_id: resolveCategoryId(tx.category_id, tx.category_name, tx.type),
      type: tx.type,
      amount: tx.amount,
      currency: tx.currency || currency,
      item: tx.item,
      note: tx.note,
      tx_date: tx.tx_date,
      tx_at: tx.tx_at ?? localDateTimeToUtcIso(tx.tx_date, "12:00", timezone),
      need_want: tx.type === "expense" ? (tx.need_want ?? null) : null,
      is_private: tx.is_private,
      source: "import" as const,
      client_tx_id: crypto.randomUUID(),
      updated_at: nowIso,
    }));

    const { data: insertedTxs, error: txErr } = await supabase
      .from("transactions")
      .insert(txRows)
      .select("id");

    if (txErr) {
      return NextResponse.json(
        { error: "Unable to restore transactions" },
        { status: 500 }
      );
    }
    addedTransactions = insertedTxs?.length ?? 0;
  }

  return NextResponse.json(
    {
      added: {
        categories: addedCategories,
        transactions: addedTransactions,
        shortcuts: addedShortcuts,
        goals: addedGoals,
        budgets: addedBudgets,
      },
      skipped: {
        transactions: preview.transactionsDuplicatesCount,
      },
    },
    { status: 201 }
  );
}
