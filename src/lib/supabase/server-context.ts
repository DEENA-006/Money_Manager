import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSupabasePublicEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { LocalSettings } from "@/lib/offline/db";
import { normalizeUserPlan, type UserPlan } from "@/lib/account/plan";
import { isOwnerUser } from "@/lib/admin/owner";
import { isRecentAuthSatisfied, REAUTH_COOKIE_NAME } from "@/lib/account/reauth";
import {
  isAppUnlockTokenValid,
  isPinResetTokenValid,
  PIN_RESET_COOKIE_NAME,
  UNLOCK_COOKIE_NAME,
} from "@/lib/security/pin";
import { APP_CONFIG, type AppLocale } from "@/config/app";
import type { NumberFormatMode } from "@/lib/format/currency";
import type {
  TextSizePreference,
  ThemePalette,
  ThemePreference,
} from "@/components/providers/theme-provider";

export interface AuthenticatedAppContext {
  isConfigured: boolean;
  userId: string | null;
  userEmail: string | null;
  pendingNewEmail: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  plan: UserPlan;
  deletionRequestedAt: string | null;
  deletionScheduledFor: string | null;
  isOwner: boolean;
  reauthSatisfied: boolean;
  reauthMethod: "password" | "magiclink" | null;
  settings: LocalSettings | null;
  settingsLoadError: boolean;
  hasHousehold: boolean;
  initialAppLocked: boolean;
  canResetPinViaReauth: boolean;
}

export async function getAuthenticatedAppContext(options?: {
  requireAuthRedirect?: boolean;
}): Promise<AuthenticatedAppContext> {
  const { isConfigured } = getSupabasePublicEnv();
  if (!isConfigured) {
    return {
      isConfigured: false,
      userId: null,
      userEmail: null,
      pendingNewEmail: null,
      displayName: null,
      avatarUrl: null,
      plan: "free",
      deletionRequestedAt: null,
      deletionScheduledFor: null,
      isOwner: false,
      reauthSatisfied: false,
      reauthMethod: null,
      settings: null,
      settingsLoadError: false,
      hasHousehold: false,
      initialAppLocked: false,
      canResetPinViaReauth: false,
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      isConfigured: false,
      userId: null,
      userEmail: null,
      pendingNewEmail: null,
      displayName: null,
      avatarUrl: null,
      plan: "free",
      deletionRequestedAt: null,
      deletionScheduledFor: null,
      isOwner: false,
      reauthSatisfied: false,
      reauthMethod: null,
      settings: null,
      settingsLoadError: false,
      hasHousehold: false,
      initialAppLocked: false,
      canResetPinViaReauth: false,
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    if (options?.requireAuthRedirect) {
      redirect("/login");
    }
    return {
      isConfigured: true,
      userId: null,
      userEmail: null,
      pendingNewEmail: null,
      displayName: null,
      avatarUrl: null,
      plan: "free",
      deletionRequestedAt: null,
      deletionScheduledFor: null,
      isOwner: false,
      reauthSatisfied: false,
      reauthMethod: null,
      settings: null,
      settingsLoadError: false,
      hasHousehold: false,
      initialAppLocked: false,
      canResetPinViaReauth: false,
    };
  }

  const [settingsRes, hhRes, profileRes] = await Promise.all([
    supabase.from("settings").select("*").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("household_members")
      .select("household_id")
      .eq("user_id", user.id)
      .limit(1),
    supabase
      .from("profiles")
      .select(
        "display_name, avatar_path, plan, last_active_date, deletion_requested_at, deletion_scheduled_for"
      )
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const metaName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : typeof user.user_metadata?.name === "string"
        ? user.user_metadata.name
        : null;

  const displayName =
    (profileRes.data?.display_name as string | null | undefined) ?? metaName ?? null;
  const plan = normalizeUserPlan(profileRes.data?.plan as string | null | undefined);
  const deletionRequestedAt =
    (profileRes.data?.deletion_requested_at as string | null | undefined) ?? null;
  const deletionScheduledFor =
    (profileRes.data?.deletion_scheduled_for as string | null | undefined) ?? null;

  // Touch minimal DAU date column (UTC date only) at most once per day
  const utcToday = new Date().toISOString().slice(0, 10);
  if (profileRes.data && profileRes.data.last_active_date !== utcToday) {
    void Promise.resolve(
      supabase
        .from("profiles")
        .update({ last_active_date: utcToday })
        .eq("user_id", user.id)
    ).catch(() => {});
  }

  let avatarUrl: string | null = null;
  const avatarPath =
    typeof profileRes.data?.avatar_path === "string"
      ? profileRes.data.avatar_path
      : null;
  if (avatarPath) {
    try {
      const { data: signed } = await supabase.storage
        .from("avatars")
        .createSignedUrl(avatarPath, 300);
      avatarUrl = signed?.signedUrl ?? null;
    } catch {
      avatarUrl = null;
    }
  }

  const row = settingsRes.data;
  const settings: LocalSettings | null = row
    ? {
        user_id: row.user_id,
        language: (row.language ?? APP_CONFIG.defaultLanguage) as AppLocale,
        currency: row.currency ?? APP_CONFIG.defaultCurrency,
        number_format: (row.number_format ?? "auto") as NumberFormatMode,
        timezone: row.timezone ?? APP_CONFIG.defaultTimezone,
        reminder_time: row.reminder_time ?? APP_CONFIG.defaultReminderTime,
        reminder_enabled: Boolean(row.reminder_enabled),
        weekly_summary_enabled: Boolean(row.weekly_summary_enabled),
        weekly_summary_day: (row.weekly_summary_day ??
          APP_CONFIG.defaultWeeklySummaryDay) as LocalSettings["weekly_summary_day"],
        weekly_summary_time:
          row.weekly_summary_time ?? APP_CONFIG.defaultWeeklySummaryTime,
        quiet_hours_start: row.quiet_hours_start ?? null,
        quiet_hours_end: row.quiet_hours_end ?? null,
        telegram_enabled: Boolean(row.telegram_enabled),
        telegram_linked: Boolean(row.telegram_chat_id),
        budget_alerts_enabled: row.budget_alerts_enabled ?? true,
        due_reminders_enabled: row.due_reminders_enabled ?? true,
        due_reminder_days_before: Array.isArray(row.due_reminder_days_before)
          ? row.due_reminder_days_before
          : [3, 1],
        unusual_alerts_enabled: row.unusual_alerts_enabled ?? true,
        unusual_alert_sensitivity: (row.unusual_alert_sensitivity ?? "medium") as
          "low" | "medium" | "high",
        unusual_alerts_push_enabled: row.unusual_alerts_push_enabled ?? true,
        report_default_tab: (row.report_default_tab ?? "month") as
          "day" | "week" | "month",
        report_default_range: (row.report_default_range ?? "this_month") as
          | "this_month"
          | "last_month"
          | "last_7_days"
          | "last_30_days"
          | "last_6_months",
        report_visible_charts: Array.isArray(row.report_visible_charts)
          ? row.report_visible_charts.map(String)
          : undefined,
        monthly_report_email_enabled: Boolean(row.monthly_report_email_enabled),
        app_lock_enabled: Boolean(row.app_lock_enabled),
        app_lock_pin_set: Boolean(row.app_lock_pin_hash),
        app_lock_timeout_seconds: (row.app_lock_timeout_seconds ?? 300) as
          0 | 60 | 300 | 900 | 1800,
        app_lock_biometric_enabled: Boolean(row.app_lock_biometric_enabled),
        weekly_backup_enabled: Boolean(row.weekly_backup_enabled),
        last_weekly_backup_at: row.last_weekly_backup_at ?? null,
        week_start_day: (row.week_start_day ?? "monday") as
          "sunday" | "monday" | "saturday",
        theme: (row.theme ?? "light") as ThemePreference,
        palette: (row.palette === "gold" ? "gold" : "green") as ThemePalette,
        text_size: (row.text_size ?? "normal") as TextSizePreference,
        monthly_income:
          row.monthly_income !== null && row.monthly_income !== undefined
            ? String(row.monthly_income)
            : null,
        monthly_savings_goal:
          row.monthly_savings_goal !== null && row.monthly_savings_goal !== undefined
            ? String(row.monthly_savings_goal)
            : null,
        onboarding_completed: Boolean(row.onboarding_completed),
        active_household_id: row.active_household_id ?? null,
        updated_at: row.updated_at ?? new Date().toISOString(),
      }
    : null;

  const cookieStore = await cookies();
  const appLockEnabled = Boolean(row?.app_lock_enabled);
  const unlockValid =
    !appLockEnabled ||
    isAppUnlockTokenValid(cookieStore.get(UNLOCK_COOKIE_NAME)?.value, user.id);
  const lastSignInMs = user.last_sign_in_at
    ? new Date(user.last_sign_in_at).getTime()
    : 0;
  const recentEmailLogin =
    Number.isFinite(lastSignInMs) && Date.now() - lastSignInMs <= 10 * 60 * 1000;
  const canResetPinViaReauth =
    recentEmailLogin ||
    isPinResetTokenValid(cookieStore.get(PIN_RESET_COOKIE_NAME)?.value, user.id);

  const recentAuth = isRecentAuthSatisfied({
    userId: user.id,
    lastSignInAt: user.last_sign_in_at,
    reauthCookieValue: cookieStore.get(REAUTH_COOKIE_NAME)?.value,
  });
  const pendingNewEmail =
    typeof (user as { new_email?: string | null }).new_email === "string" &&
    (user as { new_email?: string | null }).new_email !== (user.email ?? null)
      ? ((user as { new_email?: string | null }).new_email ?? null)
      : null;

  return {
    isConfigured: true,
    userId: user.id,
    userEmail: user.email ?? null,
    pendingNewEmail,
    displayName,
    avatarUrl,
    plan,
    deletionRequestedAt,
    deletionScheduledFor,
    isOwner: isOwnerUser(user),
    reauthSatisfied: recentAuth.ok,
    reauthMethod: recentAuth.method,
    settings,
    settingsLoadError: Boolean(settingsRes.error),
    hasHousehold: (hhRes.data?.length ?? 0) > 0,
    initialAppLocked: !unlockValid,
    canResetPinViaReauth,
  };
}
