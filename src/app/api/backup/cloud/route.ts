import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { BACKUP_RETENTION_LIMIT, buildWorkspaceBackupJson } from "@/lib/backup/backup";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { uuidSchema } from "@/lib/validation/phase1";

export async function GET(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const downloadId = new URL(request.url).searchParams.get("downloadId");
  if (downloadId) {
    if (!uuidSchema.safeParse(downloadId).success) {
      return NextResponse.json({ error: "Invalid backup id" }, { status: 400 });
    }
    const { data: row } = await supabase
      .from("user_backups")
      .select("id, storage_path, file_name")
      .eq("id", downloadId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!row) {
      return NextResponse.json({ error: "Backup not found" }, { status: 404 });
    }

    const { data: signed } = await supabase.storage
      .from("backups")
      .createSignedUrl(row.storage_path, 120);

    return NextResponse.json({
      signedUrl: signed?.signedUrl ?? null,
      fileName: row.file_name,
    });
  }

  const { data, error } = await supabase
    .from("user_backups")
    .select("id, source, file_name, file_size, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(BACKUP_RETENTION_LIMIT);

  if (error) {
    return NextResponse.json(
      { error: "Unable to list cloud backups" },
      { status: 500 }
    );
  }

  return NextResponse.json({ backups: data ?? [] });
}

export async function POST() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "backup_cloud", 15, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const [settingsRes, catsRes, txRes, scRes, budgetsRes, goalsRes] = await Promise.all([
    supabase.from("settings").select("currency").eq("user_id", user.id).maybeSingle(),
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
  const payload = buildWorkspaceBackupJson({
    currency,
    categories: (catsRes.data ?? []) as LocalCategory[],
    transactions: (txRes.data ?? []) as LocalTransaction[],
    shortcuts: (scRes.data ?? []) as LocalShortcut[],
    budgets: (budgetsRes.data ?? []) as BudgetRecord[],
    goals: (goalsRes.data ?? []) as SavingsGoalRecord[],
  });

  const jsonText = JSON.stringify(payload, null, 2);
  const bytes = new TextEncoder().encode(jsonText);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `cloud-backup-${stamp}.json`;
  const storagePath = `${user.id}/${fileName}`;

  const { error: uploadError } = await supabase.storage
    .from("backups")
    .upload(storagePath, bytes, {
      contentType: "application/json",
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json(
      { error: "Unable to upload cloud backup" },
      { status: 500 }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from("user_backups")
    .insert({
      user_id: user.id,
      source: "manual",
      storage_path: storagePath,
      file_name: fileName,
      file_size: bytes.byteLength,
    })
    .select("id, source, file_name, file_size, created_at")
    .single();

  if (insertError || !inserted) {
    await supabase.storage.from("backups").remove([storagePath]);
    return NextResponse.json(
      { error: "Unable to record cloud backup" },
      { status: 500 }
    );
  }

  // Enforce keeping only the last 4 backups
  const { data: allBackups } = await supabase
    .from("user_backups")
    .select("id, storage_path")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const excess = (allBackups ?? []).slice(BACKUP_RETENTION_LIMIT);
  if (excess.length > 0) {
    await supabase.storage.from("backups").remove(excess.map((b) => b.storage_path));
    await supabase
      .from("user_backups")
      .delete()
      .in(
        "id",
        excess.map((b) => b.id)
      )
      .eq("user_id", user.id);
  }

  return NextResponse.json({ backup: inserted }, { status: 201 });
}

export async function DELETE(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const id = new URL(request.url).searchParams.get("id");
  if (!id || !uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid backup id" }, { status: 400 });
  }

  const { data: existing } = await supabase
    .from("user_backups")
    .select("id, storage_path")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Backup not found" }, { status: 404 });
  }

  await supabase.storage.from("backups").remove([existing.storage_path]);
  await supabase.from("user_backups").delete().eq("id", id).eq("user_id", user.id);

  return NextResponse.json({ ok: true });
}
