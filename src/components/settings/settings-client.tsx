"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  LoaderCircle,
  Lock,
  Send,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";
import { canUseScheduledMonthlyReportEmail, type UserPlan } from "@/lib/account/plan";
import { APP_CONFIG, SUPPORTED_LOCALES, type AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import { SUPPORTED_CURRENCIES, type NumberFormatMode } from "@/lib/format/currency";
import { COMMON_TIMEZONES, getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { getLocalDb, type LocalSettings } from "@/lib/offline/db";
import { savePaletteOfflineFirst } from "@/lib/offline/palette-sync";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import {
  MOTION_PREFERENCE_OPTIONS,
  useMotion,
  type MotionPreference,
} from "@/lib/motion";
import { useSync } from "@/components/providers/sync-provider";
import { settingsPatchSchema } from "@/lib/validation/phase1";
import {
  REPORT_CHART_IDS,
  REPORT_DEFAULT_RANGE_VALUES,
  REPORT_TAB_VALUES,
  type ReportChartId,
  type ReportDefaultRange,
  type ReportTab,
} from "@/lib/validation/phase8";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  useTheme,
  type TextSizePreference,
  type ThemePalette,
  type ThemePreference,
} from "@/components/providers/theme-provider";
import { AppShell } from "@/components/layout/app-shell";
import { CategoryManager } from "@/components/categories/category-manager";
import { PushPermissionCard } from "@/components/notifications/push-permission-card";
import { ExportCard } from "@/components/export/export-card";
import { SettingsCategoriesSkeleton } from "@/components/ui/skeletons";

type WeekdayOption =
  "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";

const WEEKDAY_OPTIONS: readonly WeekdayOption[] = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

export function SettingsClient({
  userId,
  userEmail,
  initialSettings,
  userPlan,
  telegramFeatureEnabled = false,
  telegramBotUsername = null,
}: {
  userId: string;
  userEmail: string | null;
  initialSettings: LocalSettings | null;
  userPlan?: UserPlan;
  telegramFeatureEnabled?: boolean;
  telegramBotUsername?: string | null;
}) {
  const effectivePlan: UserPlan =
    userPlan ?? (initialSettings?.monthly_report_email_enabled ? "premium" : "free");
  const router = useRouter();
  const workspace = useWorkspaceData(userId, initialSettings);

  React.useEffect(() => {
    const redirectLegacyHash = () => {
      const hash = window.location.hash;
      const search = window.location.search;
      if (hash === "#security") {
        router.replace(`/security${search}`);
      } else if (hash === "#household") {
        router.replace(`/household${search}`);
      }
    };
    redirectLegacyHash();
    window.addEventListener("hashchange", redirectLegacyHash);
    return () => window.removeEventListener("hashchange", redirectLegacyHash);
  }, [router]);

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      timezone={workspace.settings?.timezone ?? initialSettings?.timezone ?? null}
      serverPalette={workspace.settings?.palette ?? initialSettings?.palette ?? null}
    >
      <SettingsBody
        userId={userId}
        userEmail={userEmail}
        initialSettings={initialSettings}
        effectivePlan={effectivePlan}
        workspace={workspace}
        telegramFeatureEnabled={telegramFeatureEnabled}
        telegramBotUsername={telegramBotUsername}
      />
    </AppShell>
  );
}

function SettingsBody({
  userId,
  userEmail,
  initialSettings,
  effectivePlan,
  workspace,
  telegramFeatureEnabled,
  telegramBotUsername,
}: {
  userId: string;
  userEmail: string | null;
  initialSettings: LocalSettings | null;
  effectivePlan: UserPlan;
  workspace: ReturnType<typeof useWorkspaceData>;
  telegramFeatureEnabled: boolean;
  telegramBotUsername: string | null;
}) {
  const canScheduleMonthlyEmail = canUseScheduledMonthlyReportEmail(effectivePlan);
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme, palette, setPalette, textSize, setTextSize } = useTheme();
  const { preference: motionPreference, setPreference: setMotionPreference } =
    useMotion();
  const { isOnline } = useSync();

  const effective = workspace.settings ?? initialSettings;
  const [language, setLanguage] = React.useState<AppLocale>(
    effective?.language ?? locale
  );
  const [currency, setCurrency] = React.useState(
    effective?.currency ?? APP_CONFIG.defaultCurrency
  );
  const [numberFormat, setNumberFormat] = React.useState<NumberFormatMode>(
    effective?.number_format ?? "auto"
  );
  const [timezone, setTimezone] = React.useState(
    effective?.timezone ?? APP_CONFIG.defaultTimezone
  );
  const [weekStartDay, setWeekStartDay] = React.useState<
    "sunday" | "monday" | "saturday"
  >(effective?.week_start_day ?? "monday");
  const [themePref, setThemePref] = React.useState<ThemePreference>(
    effective?.theme ?? theme
  );
  const [palettePref, setPalettePref] = React.useState<ThemePalette>(
    effective?.palette ?? palette
  );
  const [textSizePref, setTextSizePref] = React.useState<TextSizePreference>(
    effective?.text_size ?? textSize
  );
  const [reminderTime, setReminderTime] = React.useState(
    effective?.reminder_time?.slice(0, 5) ?? APP_CONFIG.defaultReminderTime
  );
  const [reminderEnabled, setReminderEnabled] = React.useState(
    effective?.reminder_enabled ?? false
  );
  const [weeklySummaryEnabled, setWeeklySummaryEnabled] = React.useState(
    effective?.weekly_summary_enabled ?? false
  );
  const [weeklySummaryDay, setWeeklySummaryDay] = React.useState<WeekdayOption>(
    effective?.weekly_summary_day ?? APP_CONFIG.defaultWeeklySummaryDay
  );
  const [weeklySummaryTime, setWeeklySummaryTime] = React.useState(
    effective?.weekly_summary_time?.slice(0, 5) ?? APP_CONFIG.defaultWeeklySummaryTime
  );
  const [quietHoursStart, setQuietHoursStart] = React.useState(
    effective?.quiet_hours_start?.slice(0, 5) ?? ""
  );
  const [quietHoursEnd, setQuietHoursEnd] = React.useState(
    effective?.quiet_hours_end?.slice(0, 5) ?? ""
  );
  const [telegramEnabled, setTelegramEnabled] = React.useState(
    effective?.telegram_enabled ?? false
  );
  const [budgetAlertsEnabled, setBudgetAlertsEnabled] = React.useState(
    effective?.budget_alerts_enabled ?? true
  );
  const [dueRemindersEnabled, setDueRemindersEnabled] = React.useState(
    effective?.due_reminders_enabled ?? true
  );
  const [dueReminderDaysBefore, setDueReminderDaysBefore] = React.useState<number[]>(
    effective?.due_reminder_days_before?.length
      ? effective.due_reminder_days_before
      : [3, 1]
  );
  const [unusualAlertsEnabled, setUnusualAlertsEnabled] = React.useState(
    effective?.unusual_alerts_enabled ?? true
  );
  const [unusualAlertSensitivity, setUnusualAlertSensitivity] = React.useState<
    "low" | "medium" | "high"
  >(effective?.unusual_alert_sensitivity ?? "medium");
  const [unusualAlertsPushEnabled, setUnusualAlertsPushEnabled] = React.useState(
    effective?.unusual_alerts_push_enabled ?? true
  );
  const [reportDefaultTab, setReportDefaultTab] = React.useState<ReportTab>(
    effective?.report_default_tab ?? "month"
  );
  const [reportDefaultRange, setReportDefaultRange] =
    React.useState<ReportDefaultRange>(effective?.report_default_range ?? "this_month");
  const [reportVisibleCharts, setReportVisibleCharts] = React.useState<string[]>(
    effective?.report_visible_charts?.length
      ? effective.report_visible_charts
      : [...REPORT_CHART_IDS]
  );
  const [monthlyReportEmailEnabled, setMonthlyReportEmailEnabled] = React.useState(
    effective?.monthly_report_email_enabled ?? false
  );
  const [testEmailBusy, setTestEmailBusy] = React.useState(false);
  const [testEmailStatus, setTestEmailStatus] = React.useState<
    "idle" | "sent" | "missing_key" | "error"
  >("idle");
  const [telegramLinked, setTelegramLinked] = React.useState(
    effective?.telegram_linked ?? false
  );
  const [telegramCode, setTelegramCode] = React.useState<string | null>(null);
  const [telegramBusy, setTelegramBusy] = React.useState(false);
  const [monthlyIncome, setMonthlyIncome] = React.useState(
    effective?.monthly_income ?? ""
  );
  const [savingsGoal, setSavingsGoal] = React.useState(
    effective?.monthly_savings_goal ?? ""
  );

  const [saving, setSaving] = React.useState(false);
  const [savedNotice, setSavedNotice] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const tzOptions = React.useMemo(() => {
    const set = new Set<string>(COMMON_TIMEZONES);
    if (timezone) set.add(timezone);
    return [...set];
  }, [timezone]);

  const handleSelectPalette = async (next: ThemePalette) => {
    setPalettePref(next);
    const result = await savePaletteOfflineFirst({
      userId: effective?.user_id,
      palette: next,
      isOnline,
    });
    if (result.settings) {
      workspace.setSettings(result.settings);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(false);

    const parsed = settingsPatchSchema.safeParse({
      language,
      currency,
      number_format: numberFormat,
      timezone,
      week_start_day: weekStartDay,
      theme: themePref,
      palette: palettePref,
      text_size: textSizePref,
      reminder_time: reminderTime,
      reminder_enabled: reminderEnabled,
      weekly_summary_enabled: weeklySummaryEnabled,
      weekly_summary_day: weeklySummaryDay,
      weekly_summary_time: weeklySummaryTime,
      quiet_hours_start: quietHoursStart.trim() || null,
      quiet_hours_end: quietHoursEnd.trim() || null,
      ...(telegramFeatureEnabled ? { telegram_enabled: telegramEnabled } : {}),
      budget_alerts_enabled: budgetAlertsEnabled,
      due_reminders_enabled: dueRemindersEnabled,
      due_reminder_days_before: dueReminderDaysBefore,
      unusual_alerts_enabled: unusualAlertsEnabled,
      unusual_alert_sensitivity: unusualAlertSensitivity,
      unusual_alerts_push_enabled: unusualAlertsPushEnabled,
      report_default_tab: reportDefaultTab,
      report_default_range: reportDefaultRange,
      report_visible_charts: reportVisibleCharts,
      monthly_report_email_enabled: canScheduleMonthlyEmail
        ? monthlyReportEmailEnabled
        : false,
      monthly_income: monthlyIncome.trim() || null,
      monthly_savings_goal: savingsGoal.trim() || null,
    });

    if (!parsed.success) {
      setErrorMsg(t(parsed.error.issues[0]?.message ?? "settings.saveError"));
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (!res.ok) {
        setErrorMsg(t("settings.saveError"));
        return;
      }
      const body = (await res.json()) as { settings: LocalSettings };
      const db = getLocalDb();
      await db.settings.put({
        ...body.settings,
        palette: palettePref,
      });
      workspace.setSettings(body.settings);
      setLocale(language);
      setTheme(themePref);
      setPalette(palettePref, { clearPending: true });
      setTextSize(textSizePref);
      setSavedNotice(true);
    } catch {
      setPalette(palettePref, { markPending: true });
      setErrorMsg(t("settings.saveError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold tracking-tight">
          {t("settings.title")}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/help"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
          >
            <span>{t("nav.helpSupport")}</span>
          </Link>
          <Link
            href="/privacy"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
          >
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            <span>{t("common.privacyPolicy")}</span>
          </Link>
          <Link
            href="/terms"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
          >
            <span>{t("common.termsOfService")}</span>
          </Link>
        </div>
      </div>

      <form
        onSubmit={handleSaveSettings}
        className="card-gold-surface space-y-4 rounded-3xl bg-card p-4 sm:p-5"
      >
        <h2 className="text-base font-semibold">{t("settings.preferencesTitle")}</h2>

        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor="set-lang" className="mb-1 block text-xs font-medium">
              {t("common.language")}
            </label>
            <select
              id="set-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value as AppLocale)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              {SUPPORTED_LOCALES.map((code) => (
                <option key={code} value={code}>
                  {LOCALE_LABELS[code].nativeName}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <label htmlFor="set-curr" className="mb-1 block text-xs font-medium">
              {t("settings.currencyLabel")}
            </label>
            <select
              id="set-curr"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.symbol} · {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <label htmlFor="set-numfmt" className="mb-1 block text-xs font-medium">
              {t("settings.numberFormatLabel")}
            </label>
            <select
              id="set-numfmt"
              value={numberFormat}
              onChange={(e) => setNumberFormat(e.target.value as NumberFormatMode)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="auto">{t("home.numberFormat.auto")}</option>
              <option value="indian">{t("home.numberFormat.indian")}</option>
              <option value="standard">{t("home.numberFormat.standard")}</option>
            </select>
          </div>

          <div className="min-w-0">
            <label htmlFor="set-tz" className="mb-1 block text-xs font-medium">
              {t("settings.timezoneLabel")}
            </label>
            <select
              id="set-tz"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              {tzOptions.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <label htmlFor="set-week" className="mb-1 block text-xs font-medium">
              {t("settings.weekStartLabel")}
            </label>
            <select
              id="set-week"
              value={weekStartDay}
              onChange={(e) =>
                setWeekStartDay(e.target.value as "sunday" | "monday" | "saturday")
              }
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              {(["monday", "sunday", "saturday"] as const).map((day) => (
                <option key={day} value={day}>
                  {t(`settings.weekDays.${day}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <label htmlFor="set-theme" className="mb-1 block text-xs font-medium">
              {t("settings.appearanceModeLabel")}
            </label>
            <select
              id="set-theme"
              value={themePref}
              onChange={(e) => setThemePref(e.target.value as ThemePreference)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              {(["light", "dark", "system"] as const).map((mode) => (
                <option key={mode} value={mode}>
                  {t(`common.themes.${mode}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0 sm:col-span-2">
            <p className="mb-1.5 text-xs font-medium">
              {t("settings.colorThemeLabel")}
            </p>
            <div
              role="group"
              aria-label={t("settings.colorThemeLabel")}
              className="grid min-w-0 gap-2.5 sm:grid-cols-2"
            >
              {(
                [
                  {
                    id: "green" as ThemePalette,
                    title: t("common.palettes.green"),
                    desc: t("settings.themeGreenDesc"),
                    bgClass: "swatch-green-bg",
                    dotClass: "swatch-green-dot",
                  },
                  {
                    id: "gold" as ThemePalette,
                    title: t("common.palettes.gold"),
                    desc: t("settings.themeGoldDesc"),
                    bgClass: "swatch-gold-bg",
                    dotClass: "swatch-gold-dot",
                  },
                ] as const
              ).map((opt) => {
                const selected = palette === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => void handleSelectPalette(opt.id)}
                    className={`flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selected
                        ? "border-primary bg-accent text-accent-foreground ring-2 ring-primary"
                        : "border-border bg-background text-foreground hover:bg-muted"
                    }`}
                  >
                    <span
                      className={`flex size-10 shrink-0 items-center justify-center rounded-xl border border-border ${opt.bgClass}`}
                      aria-hidden="true"
                    >
                      <span className={`size-4 rounded-full ${opt.dotClass}`} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{opt.title}</span>
                      <span className="block text-xs leading-snug opacity-80">
                        {opt.desc}
                      </span>
                    </span>
                    {selected && (
                      <Check
                        className="size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-w-0">
            <label htmlFor="set-size" className="mb-1 block text-xs font-medium">
              {t("common.textSize")}
            </label>
            <select
              id="set-size"
              value={textSizePref}
              onChange={(e) => setTextSizePref(e.target.value as TextSizePreference)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              {(["normal", "large", "xl"] as const).map((sz) => (
                <option key={sz} value={sz}>
                  {t(`common.textSizes.${sz}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <label htmlFor="set-animations" className="mb-1 block text-xs font-medium">
              {t("settings.animationsLabel")}
            </label>
            <select
              id="set-animations"
              data-testid="settings-animations-select"
              value={motionPreference}
              onChange={(e) => setMotionPreference(e.target.value as MotionPreference)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              {MOTION_PREFERENCE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {t(`settings.animationOptions.${opt}`)}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
              {t("settings.animationsHint")}
            </p>
          </div>

          <div className="min-w-0">
            <label htmlFor="set-rem-time" className="mb-1 block text-xs font-medium">
              {t("onboarding.reminderTimeLabel")}
            </label>
            <input
              id="set-rem-time"
              type="time"
              value={reminderTime}
              onChange={(e) => setReminderTime(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
            />
          </div>

          <div className="min-w-0">
            <label htmlFor="set-income" className="mb-1 block text-xs font-medium">
              {t("onboarding.monthlyIncomeLabel")}
            </label>
            <input
              id="set-income"
              type="text"
              inputMode="decimal"
              value={monthlyIncome}
              onChange={(e) => setMonthlyIncome(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
            />
          </div>

          <div className="min-w-0">
            <label htmlFor="set-goal" className="mb-1 block text-xs font-medium">
              {t("onboarding.savingsGoalLabel")}
            </label>
            <input
              id="set-goal"
              type="text"
              inputMode="decimal"
              value={savingsGoal}
              onChange={(e) => setSavingsGoal(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
            />
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-border bg-background/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("settings.scheduleSectionTitle")}
          </p>

          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-medium">
            <input
              type="checkbox"
              checked={reminderEnabled}
              onChange={(e) => setReminderEnabled(e.target.checked)}
              className="size-4 accent-primary"
            />
            <span>{t("onboarding.enableRemindersToggle")}</span>
          </label>

          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-medium">
            <input
              type="checkbox"
              checked={weeklySummaryEnabled}
              onChange={(e) => setWeeklySummaryEnabled(e.target.checked)}
              data-testid="weekly-summary-toggle"
              className="size-4 accent-primary"
            />
            <span>{t("settings.weeklySummaryToggle")}</span>
          </label>

          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label
                htmlFor="set-weekly-day"
                className="mb-1 block text-xs font-medium"
              >
                {t("settings.weeklySummaryDayLabel")}
              </label>
              <select
                id="set-weekly-day"
                value={weeklySummaryDay}
                onChange={(e) => setWeeklySummaryDay(e.target.value as WeekdayOption)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                {WEEKDAY_OPTIONS.map((day) => (
                  <option key={day} value={day}>
                    {t(`common.weekdays.${day}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="set-weekly-time"
                className="mb-1 block text-xs font-medium"
              >
                {t("settings.weeklySummaryTimeLabel")}
              </label>
              <input
                id="set-weekly-time"
                type="time"
                value={weeklySummaryTime}
                onChange={(e) => setWeeklySummaryTime(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="set-quiet-start"
                className="mb-1 block text-xs font-medium"
              >
                {t("settings.quietHoursStartLabel")}
              </label>
              <input
                id="set-quiet-start"
                type="time"
                value={quietHoursStart}
                onChange={(e) => setQuietHoursStart(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
              />
            </div>

            <div className="min-w-0">
              <label htmlFor="set-quiet-end" className="mb-1 block text-xs font-medium">
                {t("settings.quietHoursEndLabel")}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="set-quiet-end"
                  type="time"
                  value={quietHoursEnd}
                  onChange={(e) => setQuietHoursEnd(e.target.value)}
                  className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 font-mono text-sm"
                />
                {(quietHoursStart || quietHoursEnd) && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuietHoursStart("");
                      setQuietHoursEnd("");
                    }}
                    className="min-h-11 shrink-0 cursor-pointer rounded-xl border border-border bg-card px-3 text-xs font-medium hover:bg-muted"
                  >
                    {t("common.clear")}
                  </button>
                )}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground">
            {t("settings.quietHoursHint")}
          </p>

          <div className="space-y-3 border-t border-border pt-3">
            <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-xs font-medium">
              <input
                type="checkbox"
                checked={budgetAlertsEnabled}
                onChange={(e) => setBudgetAlertsEnabled(e.target.checked)}
                data-testid="budget-alerts-toggle"
                className="mt-0.5 size-4 accent-primary"
              />
              <span className="space-y-0.5">
                <span className="block text-foreground">
                  {t("decisions.budgetAlertsToggle")}
                </span>
                <span className="block text-[11px] font-normal text-muted-foreground">
                  {t("decisions.budgetAlertsHint")}
                </span>
              </span>
            </label>

            <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-xs font-medium">
              <input
                type="checkbox"
                checked={dueRemindersEnabled}
                onChange={(e) => setDueRemindersEnabled(e.target.checked)}
                data-testid="due-reminders-toggle"
                className="mt-0.5 size-4 accent-primary"
              />
              <span className="space-y-0.5">
                <span className="block text-foreground">
                  {t("decisions.dueRemindersToggle")}
                </span>
                <span className="block text-[11px] font-normal text-muted-foreground">
                  {t("decisions.dueRemindersHint")}
                </span>
              </span>
            </label>

            {dueRemindersEnabled && (
              <div className="space-y-1.5 pl-6">
                <p className="text-xs font-medium text-foreground">
                  {t("decisions.dueReminderLeadDaysLabel")}
                </p>
                <div className="flex flex-wrap gap-2">
                  {([7, 3, 1, 0] as const).map((dayOffset) => {
                    const selected = dueReminderDaysBefore.includes(dayOffset);
                    return (
                      <button
                        key={dayOffset}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setDueReminderDaysBefore((prev) =>
                            prev.includes(dayOffset)
                              ? prev.filter((d) => d !== dayOffset)
                              : [...prev, dayOffset].sort((a, b) => b - a)
                          )
                        }
                        className={`min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors ${
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-foreground hover:bg-muted"
                        }`}
                      >
                        {t(`decisions.leadDayOptions.${dayOffset}`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-3 border-t border-border/70 pt-3">
              <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={unusualAlertsEnabled}
                  onChange={(e) => setUnusualAlertsEnabled(e.target.checked)}
                  data-testid="unusual-alerts-toggle"
                  className="mt-0.5 size-4 accent-primary"
                />
                <span className="space-y-0.5">
                  <span className="block text-foreground">
                    {t("alerts.settingsEnabledToggle")}
                  </span>
                  <span className="block text-[11px] font-normal text-muted-foreground">
                    {t("alerts.settingsEnabledHint")}
                  </span>
                </span>
              </label>

              <div className="space-y-1.5 pl-6">
                <p className="text-xs font-medium text-foreground">
                  {t("alerts.settingsSensitivityLabel")}
                </p>
                <div
                  role="group"
                  aria-label={t("alerts.settingsSensitivityLabel")}
                  className="flex flex-wrap gap-2"
                >
                  {(["low", "medium", "high"] as const).map((level) => {
                    const selected = unusualAlertSensitivity === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        aria-pressed={selected}
                        data-testid={`unusual-sensitivity-${level}`}
                        onClick={() => setUnusualAlertSensitivity(level)}
                        className={`min-h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-foreground hover:bg-muted"
                        }`}
                      >
                        {t(`alerts.sensitivity.${level}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex min-h-11 cursor-pointer items-start gap-2.5 pl-6 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={unusualAlertsPushEnabled}
                  onChange={(e) => setUnusualAlertsPushEnabled(e.target.checked)}
                  data-testid="unusual-alerts-push-toggle"
                  className="mt-0.5 size-4 accent-primary"
                />
                <span className="space-y-0.5">
                  <span className="block text-foreground">
                    {t("alerts.settingsPushToggle")}
                  </span>
                  <span className="block text-[11px] font-normal text-muted-foreground">
                    {t("alerts.settingsPushHint")}
                  </span>
                </span>
              </label>
            </div>

            <div id="reports" className="space-y-3 border-t border-border/70 pt-3">
              <div>
                <p className="text-xs font-semibold text-foreground">
                  {t("reports.settingsTitle")}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t("reports.settingsSubtitle")}
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="set-rep-tab"
                    className="mb-1 block text-xs font-medium"
                  >
                    {t("reports.settingsDefaultTab")}
                  </label>
                  <select
                    id="set-rep-tab"
                    value={reportDefaultTab}
                    onChange={(e) => setReportDefaultTab(e.target.value as ReportTab)}
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  >
                    {REPORT_TAB_VALUES.map((mode) => (
                      <option key={mode} value={mode}>
                        {t(`analytics.modes.${mode}`)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="set-rep-range"
                    className="mb-1 block text-xs font-medium"
                  >
                    {t("reports.settingsDefaultRange")}
                  </label>
                  <select
                    id="set-rep-range"
                    value={reportDefaultRange}
                    onChange={(e) =>
                      setReportDefaultRange(e.target.value as ReportDefaultRange)
                    }
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  >
                    {REPORT_DEFAULT_RANGE_VALUES.map((rng) => (
                      <option key={rng} value={rng}>
                        {t(`reports.presets.${rng}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-foreground">
                  {t("reports.settingsVisibleCharts")}
                </p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {REPORT_CHART_IDS.map((chartId: ReportChartId) => {
                    const checked = reportVisibleCharts.includes(chartId);
                    return (
                      <label
                        key={chartId}
                        className="flex min-h-9 cursor-pointer items-center gap-2 text-xs text-foreground"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setReportVisibleCharts((prev) =>
                              e.target.checked
                                ? [...new Set([...prev, chartId])]
                                : prev.filter((c) => c !== chartId)
                            )
                          }
                          className="size-4 accent-primary"
                        />
                        <span>{t(`reports.chartToggleLabels.${chartId}`)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 rounded-2xl border border-border bg-background/60 p-3">
                <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={
                      canScheduleMonthlyEmail ? monthlyReportEmailEnabled : false
                    }
                    disabled={!canScheduleMonthlyEmail}
                    onChange={(e) => setMonthlyReportEmailEnabled(e.target.checked)}
                    data-testid="monthly-report-email-toggle"
                    className="mt-0.5 size-4 accent-primary disabled:opacity-50"
                  />
                  <span className="space-y-0.5">
                    <span className="flex flex-wrap items-center gap-2 text-foreground">
                      <span>{t("reports.settingsMonthlyEmailToggle")}</span>
                      {!canScheduleMonthlyEmail && (
                        <span
                          data-testid="monthly-report-premium-badge"
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"
                        >
                          <Lock className="size-3" aria-hidden="true" />
                          <span>{t("account.plans.premium")}</span>
                        </span>
                      )}
                    </span>
                    <span className="block text-[11px] font-normal text-muted-foreground">
                      {canScheduleMonthlyEmail
                        ? t("reports.settingsMonthlyEmailHint")
                        : t("settings.monthlyReportPremiumLock")}
                    </span>
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testEmailBusy}
                  data-testid="send-test-report-btn"
                  onClick={async () => {
                    setTestEmailBusy(true);
                    setTestEmailStatus("idle");
                    try {
                      const res = await fetch("/api/reports/test-email", {
                        method: "POST",
                      });
                      if (res.ok) {
                        setTestEmailStatus("sent");
                      } else if (res.status === 503) {
                        setTestEmailStatus("missing_key");
                      } else {
                        setTestEmailStatus("error");
                      }
                    } catch {
                      setTestEmailStatus("error");
                    } finally {
                      setTestEmailBusy(false);
                    }
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-muted disabled:opacity-50"
                >
                  <span>{t("reports.sendTestEmailButton")}</span>
                </button>
                {testEmailStatus === "sent" && (
                  <span role="status" className="text-xs font-medium text-income">
                    {t("reports.sendTestEmailSuccess")}
                  </span>
                )}
                {testEmailStatus === "missing_key" && (
                  <span role="alert" className="text-xs font-medium text-expense">
                    {t("reports.sendTestEmailMissingKey")}
                  </span>
                )}
                {testEmailStatus === "error" && (
                  <span role="alert" className="text-xs font-medium text-expense">
                    {t("reports.sendTestEmailError")}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-expense">
            {errorMsg}
          </p>
        )}

        {savedNotice && (
          <p
            role="status"
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
          >
            <Check className="size-4" aria-hidden="true" />
            <span>{t("settings.savedSuccess")}</span>
          </p>
        )}

        <div>
          <button
            type="submit"
            disabled={saving}
            className="btn-gold-gradient inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:opacity-60"
          >
            {saving && (
              <LoaderCircle
                className="size-4 motion-safe:animate-spin"
                aria-hidden="true"
              />
            )}
            <span>{saving ? t("common.saving") : t("common.save")}</span>
          </button>
        </div>
      </form>

      <section
        id="notifications"
        className="card-gold-surface space-y-4 rounded-3xl bg-card p-4 sm:p-5"
      >
        <div>
          <h2 className="text-base font-semibold">
            {t("settings.notificationsSectionTitle")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t("settings.notificationsSectionSubtitle")}
          </p>
        </div>

        <PushPermissionCard timezone={timezone} />

        {telegramFeatureEnabled && (
          <div className="space-y-3 rounded-2xl border border-border bg-background/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Send className="size-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-foreground">
                  {t("settings.telegramTitle")}
                </h3>
              </div>
              <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-accent-foreground">
                {telegramLinked
                  ? t("settings.telegramConnected")
                  : t("settings.telegramNotConnected")}
              </span>
            </div>

            <p className="text-xs text-muted-foreground">
              {t("settings.telegramDesc")}
            </p>

            {telegramLinked ? (
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={telegramEnabled}
                    onChange={(e) => setTelegramEnabled(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  <span>{t("settings.telegramToggle")}</span>
                </label>
                <button
                  type="button"
                  disabled={telegramBusy}
                  onClick={async () => {
                    setTelegramBusy(true);
                    try {
                      const res = await fetch("/api/telegram/link", {
                        method: "DELETE",
                      });
                      if (res.ok) {
                        setTelegramLinked(false);
                        setTelegramEnabled(false);
                        setTelegramCode(null);
                      }
                    } finally {
                      setTelegramBusy(false);
                    }
                  }}
                  className="min-h-11 cursor-pointer rounded-xl border border-border px-3 text-xs font-medium text-expense hover:bg-expense-muted disabled:opacity-50"
                >
                  {t("settings.telegramDisconnect")}
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={telegramBusy}
                  onClick={async () => {
                    setTelegramBusy(true);
                    try {
                      const res = await fetch("/api/telegram/link", {
                        method: "POST",
                      });
                      if (res.ok) {
                        const body = (await res.json()) as { code: string };
                        setTelegramCode(body.code);
                      }
                    } finally {
                      setTelegramBusy(false);
                    }
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-muted disabled:opacity-50"
                >
                  <span>{t("settings.telegramGenerateCode")}</span>
                </button>

                {telegramCode && (
                  <div className="rounded-xl border border-border bg-card p-3 text-xs">
                    <p className="font-semibold text-foreground">
                      {t("settings.telegramCodeLabel")}:{" "}
                      <span className="font-mono tracking-wider text-primary">
                        {telegramCode}
                      </span>
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      {t("settings.telegramCodeInstructions")}
                    </p>
                    {telegramBotUsername && (
                      <a
                        href={`https://t.me/${telegramBotUsername}?start=${telegramCode}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-block font-semibold text-primary underline"
                      >
                        t.me/{telegramBotUsername}
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <section
        id="categories"
        className="card-gold-surface space-y-3 rounded-3xl bg-card p-4 sm:p-5"
      >
        <div>
          <h2 className="text-base font-semibold">{t("settings.categoriesTitle")}</h2>
          <p className="text-xs text-muted-foreground">
            {t("settings.categoriesSubtitle")}
          </p>
        </div>

        {workspace.loading ? (
          <SettingsCategoriesSkeleton />
        ) : (
          <CategoryManager
            categories={workspace.categories}
            onCategoriesChange={workspace.setCategories}
          />
        )}
      </section>

      <ExportCard
        transactions={workspace.transactions}
        categories={workspace.categories}
        currency={currency}
        numberFormat={numberFormat}
        todayDate={getLocalDateKeyInTimezone(new Date(), timezone)}
      />

      <section
        data-testid="settings-more-pages-card"
        aria-label={t("settings.moreToolsTitle")}
        className="card-soft-surface space-y-3 rounded-3xl bg-card p-4 sm:p-5"
      >
        <div>
          <h2 className="text-base font-semibold text-foreground">
            {t("settings.moreToolsTitle")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t("settings.moreToolsSubtitle")}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Link
            href="/account"
            aria-label={t("nav.account")}
            className="flex min-h-11 flex-col justify-between gap-2 rounded-2xl border border-border bg-background p-4 transition-colors hover:bg-muted"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <UserCog className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{t("nav.account")}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("settings.accountLinkDesc")}
              </p>
            </div>
            <span className="inline-flex w-fit items-center gap-1 rounded-xl border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground">
              <span>{t("common.openAction")}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </span>
          </Link>
          <Link
            href="/security"
            aria-label={t("nav.security")}
            className="flex min-h-11 flex-col justify-between gap-2 rounded-2xl border border-border bg-background p-4 transition-colors hover:bg-muted"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Lock className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{t("nav.security")}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("settings.securityLinkDesc")}
              </p>
            </div>
            <span className="inline-flex w-fit items-center gap-1 rounded-xl border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground">
              <span>{t("common.openAction")}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </span>
          </Link>
          <Link
            href="/household"
            aria-label={t("nav.household")}
            className="flex min-h-11 flex-col justify-between gap-2 rounded-2xl border border-border bg-background p-4 transition-colors hover:bg-muted"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Users className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{t("nav.household")}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("settings.householdLinkDesc")}
              </p>
            </div>
            <span className="inline-flex w-fit items-center gap-1 rounded-xl border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground">
              <span>{t("common.openAction")}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </span>
          </Link>
        </div>
      </section>
    </div>
  );
}
