import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { isAppUnlockTokenValid, UNLOCK_COOKIE_NAME } from "@/lib/security/pin";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { deleteAllDataSchema } from "@/lib/validation/phase6";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(
    supabase,
    "privacy_delete_all",
    5,
    3600
  );
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = deleteAllDataSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Typed confirmation 'DELETE' is required" },
      { status: 400 }
    );
  }

  const { data: userSettings } = await supabase
    .from("settings")
    .select("app_lock_enabled")
    .eq("user_id", user.id)
    .maybeSingle();

  if (userSettings?.app_lock_enabled) {
    const cookieStore = await cookies();
    if (!isAppUnlockTokenValid(cookieStore.get(UNLOCK_COOKIE_NAME)?.value, user.id)) {
      return NextResponse.json(
        { error: "Unlock app lock before deleting all data" },
        { status: 423 }
      );
    }
  }

  // Clean up user's Storage objects in receipts and backups buckets
  const [receiptRowsRes, backupRowsRes] = await Promise.all([
    supabase.from("transaction_receipts").select("storage_path").eq("user_id", user.id),
    supabase.from("user_backups").select("storage_path").eq("user_id", user.id),
  ]);

  const receiptPaths = (receiptRowsRes.data ?? []).map((r) => r.storage_path);
  if (receiptPaths.length > 0) {
    await supabase.storage.from("receipts").remove(receiptPaths);
  }
  const backupPaths = (backupRowsRes.data ?? []).map((b) => b.storage_path);
  if (backupPaths.length > 0) {
    await supabase.storage.from("backups").remove(backupPaths);
  }

  // Remove user-scoped financial tables strictly for user.id
  await Promise.all([
    supabase.from("transaction_receipts").delete().eq("user_id", user.id),
    supabase.from("merchant_category_mappings").delete().eq("user_id", user.id),
    supabase.from("import_batches").delete().eq("user_id", user.id),
    supabase.from("alert_dispatch_log").delete().eq("user_id", user.id),
    supabase.from("loan_rate_changes").delete().eq("user_id", user.id),
    supabase.from("user_backups").delete().eq("user_id", user.id),
    supabase.from("app_lock_credentials").delete().eq("user_id", user.id),
    supabase.from("notifications").delete().eq("user_id", user.id),
    supabase.from("daily_logs").delete().eq("user_id", user.id),
    supabase.from("shortcuts").delete().eq("user_id", user.id),
    supabase.from("recurring_rules").delete().eq("user_id", user.id),
    supabase.from("planned_expenses").delete().eq("user_id", user.id),
    supabase.from("bills_dues").delete().eq("user_id", user.id),
    supabase.from("unusual_alerts").delete().eq("user_id", user.id),
    supabase.from("unusual_alert_feedback").delete().eq("user_id", user.id),
    supabase.from("saved_report_views").delete().eq("user_id", user.id),
    supabase.from("report_share_links").delete().eq("user_id", user.id),
    supabase.from("monthly_report_dispatch_log").delete().eq("user_id", user.id),
  ]);

  await supabase.from("loans").delete().eq("user_id", user.id);
  await supabase.from("transactions").delete().eq("user_id", user.id);
  await supabase.from("budgets").delete().eq("user_id", user.id);
  await supabase.from("savings_goals").delete().eq("user_id", user.id);

  // Leave/dissolve memberships & owned households
  await supabase.from("household_members").delete().eq("user_id", user.id);
  await supabase.from("households").delete().eq("user_id", user.id);

  // Remove user's custom categories (preserve built-in defaults for smooth continued usage)
  await supabase
    .from("categories")
    .delete()
    .eq("user_id", user.id)
    .is("system_key", null);

  await supabase
    .from("settings")
    .update({
      app_lock_enabled: false,
      app_lock_pin_hash: null,
      app_lock_biometric_enabled: false,
      weekly_backup_enabled: false,
      unusual_alerts_enabled: true,
      unusual_alert_sensitivity: "medium",
      unusual_alerts_push_enabled: true,
      report_default_tab: "month",
      report_default_range: "this_month",
      monthly_report_email_enabled: false,
      active_household_id: null,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", user.id);

  const res = NextResponse.json({ ok: true, wipeLocal: true });
  res.cookies.delete(UNLOCK_COOKIE_NAME);
  return res;
}
