import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  isAppUnlockTokenValid,
  isPinResetTokenValid,
  PIN_RESET_COOKIE_NAME,
  UNLOCK_COOKIE_NAME,
} from "@/lib/security/pin";

function isRecentEmailLogin(lastSignInAt?: string | null): boolean {
  if (!lastSignInAt) return false;
  const ms = new Date(lastSignInAt).getTime();
  return Number.isFinite(ms) && Date.now() - ms <= 10 * 60 * 1000;
}

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const [settingsRes, credsRes] = await Promise.all([
    supabase
      .from("settings")
      .select(
        "app_lock_enabled, app_lock_pin_hash, app_lock_timeout_seconds, app_lock_biometric_enabled, weekly_backup_enabled, last_weekly_backup_at"
      )
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("app_lock_credentials")
      .select("id, device_label, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  const row = settingsRes.data;
  const appLockEnabled = Boolean(row?.app_lock_enabled);
  const cookieStore = await cookies();
  const unlockCookie = cookieStore.get(UNLOCK_COOKIE_NAME)?.value;
  const resetCookie = cookieStore.get(PIN_RESET_COOKIE_NAME)?.value;

  const isUnlocked = !appLockEnabled || isAppUnlockTokenValid(unlockCookie, user.id);
  const canResetViaReauth =
    isPinResetTokenValid(resetCookie, user.id) ||
    isRecentEmailLogin(user.last_sign_in_at);

  return NextResponse.json({
    appLockEnabled,
    pinSet: Boolean(row?.app_lock_pin_hash),
    biometricEnabled: Boolean(row?.app_lock_biometric_enabled),
    timeoutSeconds: Number(row?.app_lock_timeout_seconds ?? 300),
    weeklyBackupEnabled: Boolean(row?.weekly_backup_enabled),
    lastWeeklyBackupAt: row?.last_weekly_backup_at ?? null,
    locked: !isUnlocked,
    canResetViaReauth,
    credentials: credsRes.data ?? [],
  });
}
