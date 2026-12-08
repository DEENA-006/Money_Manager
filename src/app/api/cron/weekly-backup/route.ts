import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { APP_CONFIG } from "@/config/app";
import { BACKUP_RETENTION_LIMIT, buildWorkspaceBackupJson } from "@/lib/backup/backup";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import { getSupabasePublicEnv } from "@/lib/env";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";

const SIX_DAYS_MS = 6 * 24 * 60 * 60 * 1000;

async function handleWeeklyBackupCron(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { url, isConfigured } = getSupabasePublicEnv();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!isConfigured || !serviceKey) {
    return NextResponse.json({ error: "Server credentials missing" }, { status: 503 });
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: optedInUsers, error } = await admin
    .from("settings")
    .select("user_id, currency, last_weekly_backup_at")
    .eq("weekly_backup_enabled", true);

  if (error) {
    return NextResponse.json(
      { error: "Unable to query weekly backup users" },
      { status: 500 }
    );
  }

  const now = new Date();
  let createdBackups = 0;

  for (const row of optedInUsers ?? []) {
    if (
      row.last_weekly_backup_at &&
      now.getTime() - new Date(row.last_weekly_backup_at).getTime() < SIX_DAYS_MS
    ) {
      continue;
    }

    const uid = String(row.user_id);
    const [catsRes, txRes, scRes, budgetsRes, goalsRes] = await Promise.all([
      admin.from("categories").select("*").eq("user_id", uid),
      admin.from("transactions").select("*").eq("user_id", uid).is("deleted_at", null),
      admin.from("shortcuts").select("*").eq("user_id", uid).is("deleted_at", null),
      admin.from("budgets").select("*").eq("user_id", uid).eq("period", "monthly"),
      admin
        .from("savings_goals")
        .select("*")
        .eq("user_id", uid)
        .eq("is_archived", false),
    ]);

    const payload = buildWorkspaceBackupJson({
      currency: row.currency ?? APP_CONFIG.defaultCurrency,
      categories: (catsRes.data ?? []) as LocalCategory[],
      transactions: (txRes.data ?? []) as LocalTransaction[],
      shortcuts: (scRes.data ?? []) as LocalShortcut[],
      budgets: (budgetsRes.data ?? []) as BudgetRecord[],
      goals: (goalsRes.data ?? []) as SavingsGoalRecord[],
    });

    const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2));
    const stamp = now.toISOString().replace(/[:.]/g, "-");
    const fileName = `weekly-backup-${stamp}.json`;
    const storagePath = `${uid}/${fileName}`;

    const { error: uploadErr } = await admin.storage
      .from("backups")
      .upload(storagePath, bytes, {
        contentType: "application/json",
        upsert: false,
      });
    if (uploadErr) continue;

    await admin.from("user_backups").insert({
      user_id: uid,
      source: "weekly_cron",
      storage_path: storagePath,
      file_name: fileName,
      file_size: bytes.byteLength,
    });

    await admin
      .from("settings")
      .update({ last_weekly_backup_at: now.toISOString() })
      .eq("user_id", uid);

    // Prune older snapshots beyond the last 4 per user
    const { data: allBackups } = await admin
      .from("user_backups")
      .select("id, storage_path")
      .eq("user_id", uid)
      .order("created_at", { ascending: false });

    const excess = (allBackups ?? []).slice(BACKUP_RETENTION_LIMIT);
    if (excess.length > 0) {
      await admin.storage.from("backups").remove(excess.map((b) => b.storage_path));
      await admin
        .from("user_backups")
        .delete()
        .in(
          "id",
          excess.map((b) => b.id)
        );
    }

    createdBackups += 1;
  }

  return NextResponse.json({
    checkedUsers: optedInUsers?.length ?? 0,
    createdBackups,
  });
}

export async function GET(request: Request) {
  return handleWeeklyBackupCron(request);
}

export async function POST(request: Request) {
  return handleWeeklyBackupCron(request);
}
