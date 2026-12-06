import { redirect } from "next/navigation";
import { getSupabasePublicEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { LocalSettings } from "@/lib/offline/db";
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
  displayName: string | null;
  settings: LocalSettings | null;
  settingsLoadError: boolean;
  hasHousehold: boolean;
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
      displayName: null,
      settings: null,
      settingsLoadError: false,
      hasHousehold: false,
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      isConfigured: false,
      userId: null,
      userEmail: null,
      displayName: null,
      settings: null,
      settingsLoadError: false,
      hasHousehold: false,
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
      displayName: null,
      settings: null,
      settingsLoadError: false,
      hasHousehold: false,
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
      .select("display_name")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const metaName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : typeof user.user_metadata?.name === "string"
        ? user.user_metadata.name
        : null;

  const displayName = profileRes.data?.display_name ?? metaName ?? null;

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

  return {
    isConfigured: true,
    userId: user.id,
    userEmail: user.email ?? null,
    displayName,
    settings,
    settingsLoadError: Boolean(settingsRes.error),
    hasHousehold: (hhRes.data?.length ?? 0) > 0,
  };
}
