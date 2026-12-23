"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Globe,
  HelpCircle,
  Languages,
  LoaderCircle,
  Lock,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  UserCog,
  Users,
  Volume2,
  Vibrate,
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
import { useAppLockInitial } from "@/components/security/app-lock-context";

type WeekdayOption =
  "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";

type SettingsView =
  "hub" | "appearance" | "language" | "notifications" | "privacy" | "review";

type ExtendedTextSize = "small" | TextSizePreference;
type UiStylePreset = "rounded" | "soft" | "crisp";

const UI_STYLE_STORAGE_KEY = "mm_ui_style";
const FINE_TEXT_SIZE_STORAGE_KEY = "mm_text_size_fine";
const NOTIFY_CHIME_STORAGE_KEY = "mm_notify_chime";
const NOTIFY_BUZZ_STORAGE_KEY = "mm_notify_buzz";

const WEEKDAY_OPTIONS: readonly WeekdayOption[] = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const UI_STYLE_RADIUS_CLASS: Record<UiStylePreset, string> = {
  rounded: "rounded-[20px]",
  soft: "rounded-[12px]",
  crisp: "rounded-[6px]",
};

const TEXT_SIZE_PREVIEW_CLASS: Record<ExtendedTextSize, string> = {
  small: "text-[13px]",
  normal: "text-[15px]",
  large: "text-[17px]",
  xl: "text-[19px]",
};

const LANGUAGE_LIVE_PREVIEW: Record<AppLocale, { greeting: string; subtitle: string }> =
  {
    en: {
      greeting: "Hello",
      subtitle: "Menus and replies in English",
    },
    ta: {
      greeting: "வணக்கம்",
      subtitle: "தமிழ் மொழியில் மெனுக்கள் மற்றும் பதில்கள்",
    },
    hi: {
      greeting: "नमस्ते",
      subtitle: "हिन्दी में मेनू और उत्तर",
    },
  };

function readStoredUiStyle(): UiStylePreset {
  if (typeof window === "undefined") return "rounded";
  try {
    const val = window.localStorage.getItem(UI_STYLE_STORAGE_KEY);
    if (val === "rounded" || val === "soft" || val === "crisp") return val;
  } catch {
    // Ignore storage read failure in restricted webviews.
  }
  return "rounded";
}

function readStoredBool(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const val = window.localStorage.getItem(key);
    if (val === "true") return true;
    if (val === "false") return false;
  } catch {
    // Ignore storage read failure.
  }
  return fallback;
}

function applyDocumentUiPreferences(
  uiStyle: UiStylePreset,
  textSize: ExtendedTextSize
) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-ui-style", uiStyle);
  document.documentElement.setAttribute("data-text-size", textSize);
}

function PillSwitch({
  id,
  label,
  description,
  checked,
  disabled = false,
  testId,
  onChange,
  badge,
}: {
  id?: string;
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  testId?: string;
  onChange: (next: boolean) => void;
  badge?: React.ReactNode;
}) {
  return (
    <label
      htmlFor={id}
      className="group flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-2xl px-2 py-2 transition-colors hover:bg-muted/40"
    >
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
          <span>{label}</span>
          {badge}
        </span>
        {description && (
          <span className="block text-xs leading-snug text-muted-foreground">
            {description}
          </span>
        )}
      </span>
      <span className="relative inline-flex h-7 w-12 shrink-0 items-center">
        <input
          id={id}
          type="checkbox"
          role="switch"
          data-testid={testId}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
        <span
          aria-hidden="true"
          className={`mm-pill-switch-track pointer-events-none flex h-7 w-12 items-center rounded-full border p-0.5 peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:opacity-50 ${
            checked ? "border-primary bg-primary" : "border-border bg-muted"
          }`}
        >
          <span
            className={`mm-pill-switch-thumb flex size-6 items-center justify-center rounded-full shadow-sm ${
              checked
                ? "translate-x-5 bg-primary-foreground text-primary"
                : "translate-x-0 bg-card text-transparent"
            }`}
          >
            <Check className="size-3.5 stroke-[2.5]" />
          </span>
        </span>
      </span>
    </label>
  );
}

function HubRowButton({
  icon: Icon,
  title,
  subtitle,
  testId,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle: string;
  testId: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className="mm-auth-press flex min-h-[60px] w-full cursor-pointer items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span
        className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary"
        aria-hidden="true"
      >
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    </button>
  );
}

function SubPageHeader({
  title,
  subtitle,
  backLabel,
  onBack,
  backButtonRef,
}: {
  title: string;
  subtitle?: string;
  backLabel: string;
  onBack: () => void;
  backButtonRef: React.RefObject<HTMLButtonElement | null>;
}) {
  return (
    <div className="flex items-center gap-3">
      <button
        ref={backButtonRef}
        type="button"
        onClick={onBack}
        aria-label={backLabel}
        data-testid="settings-subpage-back"
        className="mm-auth-press flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronLeft className="size-5" aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="font-display truncate text-2xl font-bold tracking-tight text-foreground">
          {title}
        </h1>
        {subtitle && (
          <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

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

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      timezone={workspace.settings?.timezone ?? initialSettings?.timezone ?? null}
      serverPalette={workspace.settings?.palette ?? initialSettings?.palette ?? null}
    >
      <SettingsBody
        initialSettings={initialSettings}
        effectivePlan={effectivePlan}
        workspace={workspace}
        telegramFeatureEnabled={telegramFeatureEnabled}
        telegramBotUsername={telegramBotUsername}
        router={router}
      />
    </AppShell>
  );
}

function SettingsBody({
  initialSettings,
  effectivePlan,
  workspace,
  telegramFeatureEnabled,
  telegramBotUsername,
  router,
}: {
  initialSettings: LocalSettings | null;
  effectivePlan: UserPlan;
  workspace: ReturnType<typeof useWorkspaceData>;
  telegramFeatureEnabled: boolean;
  telegramBotUsername: string | null;
  router: ReturnType<typeof useRouter>;
}) {
  const canScheduleMonthlyEmail = canUseScheduledMonthlyReportEmail(effectivePlan);
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme, palette, setPalette, textSize, setTextSize } = useTheme();
  const { preference: motionPreference, setPreference: setMotionPreference } =
    useMotion();
  const { isOnline } = useSync();
  const appLock = useAppLockInitial();

  const effective = workspace.settings ?? initialSettings;
  const initialUiStyle = React.useMemo(() => readStoredUiStyle(), []);
  const initialFineTextSize = React.useMemo<ExtendedTextSize>(() => {
    if (typeof window !== "undefined") {
      try {
        if (window.localStorage.getItem(FINE_TEXT_SIZE_STORAGE_KEY) === "small") {
          return "small";
        }
      } catch {
        // Ignore storage error.
      }
    }
    return effective?.text_size ?? textSize;
  }, [effective?.text_size, textSize]);

  const initialNotifyChime = React.useMemo(
    () => readStoredBool(NOTIFY_CHIME_STORAGE_KEY, true),
    []
  );
  const initialNotifyBuzz = React.useMemo(
    () => readStoredBool(NOTIFY_BUZZ_STORAGE_KEY, true),
    []
  );

  // Sub-page navigation & transition direction
  const [view, setView] = React.useState<SettingsView>("hub");
  const [slideDir, setSlideDir] = React.useState<"forward" | "backward">("forward");
  const lastTriggerTestIdRef = React.useRef<string | null>(null);
  const subBackButtonRef = React.useRef<HTMLButtonElement | null>(null);

  // Form & device preference state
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
  const [textSizePref, setTextSizePref] =
    React.useState<ExtendedTextSize>(initialFineTextSize);
  const [uiStyle, setUiStyle] = React.useState<UiStylePreset>(initialUiStyle);
  const [notifyChime, setNotifyChime] = React.useState(initialNotifyChime);
  const [notifyBuzz, setNotifyBuzz] = React.useState(initialNotifyBuzz);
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
  const [paletteTouched, setPaletteTouched] = React.useState(false);

  // Track baseline committed snapshot for exact pending change counter + Discard
  const [baseline, setBaseline] = React.useState(() => ({
    language: effective?.language ?? locale,
    currency: effective?.currency ?? APP_CONFIG.defaultCurrency,
    numberFormat: effective?.number_format ?? ("auto" as NumberFormatMode),
    timezone: effective?.timezone ?? APP_CONFIG.defaultTimezone,
    weekStartDay:
      effective?.week_start_day ?? ("monday" as "sunday" | "monday" | "saturday"),
    themePref: effective?.theme ?? theme,
    palettePref: effective?.palette ?? palette,
    textSizePref: initialFineTextSize,
    uiStyle: initialUiStyle,
    notifyChime: initialNotifyChime,
    notifyBuzz: initialNotifyBuzz,
    reminderTime:
      effective?.reminder_time?.slice(0, 5) ?? APP_CONFIG.defaultReminderTime,
    reminderEnabled: effective?.reminder_enabled ?? false,
    weeklySummaryEnabled: effective?.weekly_summary_enabled ?? false,
    weeklySummaryDay:
      effective?.weekly_summary_day ?? APP_CONFIG.defaultWeeklySummaryDay,
    weeklySummaryTime:
      effective?.weekly_summary_time?.slice(0, 5) ??
      APP_CONFIG.defaultWeeklySummaryTime,
    quietHoursStart: effective?.quiet_hours_start?.slice(0, 5) ?? "",
    quietHoursEnd: effective?.quiet_hours_end?.slice(0, 5) ?? "",
    telegramEnabled: effective?.telegram_enabled ?? false,
    budgetAlertsEnabled: effective?.budget_alerts_enabled ?? true,
    dueRemindersEnabled: effective?.due_reminders_enabled ?? true,
    dueReminderDaysBefore: effective?.due_reminder_days_before?.length
      ? effective.due_reminder_days_before
      : [3, 1],
    unusualAlertsEnabled: effective?.unusual_alerts_enabled ?? true,
    unusualAlertSensitivity:
      effective?.unusual_alert_sensitivity ?? ("medium" as "low" | "medium" | "high"),
    unusualAlertsPushEnabled: effective?.unusual_alerts_push_enabled ?? true,
    reportDefaultTab: effective?.report_default_tab ?? ("month" as ReportTab),
    reportDefaultRange:
      effective?.report_default_range ?? ("this_month" as ReportDefaultRange),
    reportVisibleCharts: effective?.report_visible_charts?.length
      ? effective.report_visible_charts
      : [...REPORT_CHART_IDS],
    monthlyReportEmailEnabled: effective?.monthly_report_email_enabled ?? false,
    monthlyIncome: effective?.monthly_income ?? "",
    savingsGoal: effective?.monthly_savings_goal ?? "",
  }));

  // Handle legacy hash redirects AND deep-link section hashes cleanly
  React.useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash;
      const search = window.location.search;
      if (hash === "#security") {
        router.replace(`/security${search}`);
        return;
      }
      if (hash === "#household") {
        router.replace(`/household${search}`);
        return;
      }
      if (hash === "#notifications" || hash === "#reports") {
        setView("notifications");
      } else if (hash === "#categories" || hash === "#language") {
        setView("language");
      } else if (hash === "#appearance") {
        setView("appearance");
      } else if (hash === "#privacy") {
        setView("privacy");
      }
    };
    handleHash();
    window.addEventListener("hashchange", handleHash);
    return () => window.removeEventListener("hashchange", handleHash);
  }, [router]);

  const openSubView = React.useCallback(
    (next: SettingsView, triggerTestId?: string) => {
      if (triggerTestId) {
        lastTriggerTestIdRef.current = triggerTestId;
      }
      setSlideDir(next === "hub" ? "backward" : "forward");
      setView(next);
      setSavedNotice(false);
      setErrorMsg(null);
    },
    []
  );

  const handleBackToHub = React.useCallback(() => {
    setSlideDir("backward");
    setView("hub");
    const restoreId = lastTriggerTestIdRef.current;
    if (restoreId) {
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`[data-testid="${restoreId}"]`);
        el?.focus();
      });
    }
  }, []);

  React.useEffect(() => {
    if (view !== "hub") {
      subBackButtonRef.current?.focus();
    }
  }, [view]);

  React.useEffect(() => {
    if (view === "hub") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (
        document.activeElement &&
        ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)
      ) {
        (document.activeElement as HTMLElement).blur();
        return;
      }
      e.preventDefault();
      handleBackToHub();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, handleBackToHub]);

  const tzOptions = React.useMemo(() => {
    const set = new Set<string>(COMMON_TIMEZONES);
    if (timezone) set.add(timezone);
    return [...set];
  }, [timezone]);

  const pendingChangesCount = React.useMemo(() => {
    let count = 0;
    if (language !== baseline.language) count++;
    if (currency !== baseline.currency) count++;
    if (numberFormat !== baseline.numberFormat) count++;
    if (timezone !== baseline.timezone) count++;
    if (weekStartDay !== baseline.weekStartDay) count++;
    if (themePref !== baseline.themePref) count++;
    if (paletteTouched || palettePref !== baseline.palettePref) count++;
    if (textSizePref !== baseline.textSizePref) count++;
    if (uiStyle !== baseline.uiStyle) count++;
    if (notifyChime !== baseline.notifyChime) count++;
    if (notifyBuzz !== baseline.notifyBuzz) count++;
    if (reminderTime !== baseline.reminderTime) count++;
    if (reminderEnabled !== baseline.reminderEnabled) count++;
    if (weeklySummaryEnabled !== baseline.weeklySummaryEnabled) count++;
    if (weeklySummaryDay !== baseline.weeklySummaryDay) count++;
    if (weeklySummaryTime !== baseline.weeklySummaryTime) count++;
    if (quietHoursStart !== baseline.quietHoursStart) count++;
    if (quietHoursEnd !== baseline.quietHoursEnd) count++;
    if (telegramFeatureEnabled && telegramEnabled !== baseline.telegramEnabled) count++;
    if (budgetAlertsEnabled !== baseline.budgetAlertsEnabled) count++;
    if (dueRemindersEnabled !== baseline.dueRemindersEnabled) count++;
    if (
      [...dueReminderDaysBefore].sort().join(",") !==
      [...baseline.dueReminderDaysBefore].sort().join(",")
    ) {
      count++;
    }
    if (unusualAlertsEnabled !== baseline.unusualAlertsEnabled) count++;
    if (unusualAlertSensitivity !== baseline.unusualAlertSensitivity) count++;
    if (unusualAlertsPushEnabled !== baseline.unusualAlertsPushEnabled) count++;
    if (reportDefaultTab !== baseline.reportDefaultTab) count++;
    if (reportDefaultRange !== baseline.reportDefaultRange) count++;
    if (
      [...reportVisibleCharts].sort().join(",") !==
      [...baseline.reportVisibleCharts].sort().join(",")
    ) {
      count++;
    }
    if (
      canScheduleMonthlyEmail &&
      monthlyReportEmailEnabled !== baseline.monthlyReportEmailEnabled
    ) {
      count++;
    }
    if ((monthlyIncome.trim() || "") !== (baseline.monthlyIncome || "")) count++;
    if ((savingsGoal.trim() || "") !== (baseline.savingsGoal || "")) count++;
    return count;
  }, [
    baseline,
    budgetAlertsEnabled,
    canScheduleMonthlyEmail,
    currency,
    dueReminderDaysBefore,
    dueRemindersEnabled,
    language,
    monthlyIncome,
    monthlyReportEmailEnabled,
    notifyBuzz,
    notifyChime,
    numberFormat,
    palettePref,
    paletteTouched,
    quietHoursEnd,
    quietHoursStart,
    reminderEnabled,
    reminderTime,
    reportDefaultRange,
    reportDefaultTab,
    reportVisibleCharts,
    savingsGoal,
    telegramEnabled,
    telegramFeatureEnabled,
    textSizePref,
    themePref,
    timezone,
    uiStyle,
    unusualAlertSensitivity,
    unusualAlertsEnabled,
    unusualAlertsPushEnabled,
    weekStartDay,
    weeklySummaryDay,
    weeklySummaryEnabled,
    weeklySummaryTime,
  ]);

  const handleSelectPalette = async (next: ThemePalette) => {
    setPalettePref(next);
    setPaletteTouched(true);
    const result = await savePaletteOfflineFirst({
      userId: effective?.user_id,
      palette: next,
      isOnline,
    });
    if (result.settings) {
      workspace.setSettings(result.settings);
    }
  };

  const handleDiscard = () => {
    setPaletteTouched(false);
    setLanguage(baseline.language);
    setCurrency(baseline.currency);
    setNumberFormat(baseline.numberFormat);
    setTimezone(baseline.timezone);
    setWeekStartDay(baseline.weekStartDay);
    setThemePref(baseline.themePref);
    setPalettePref(baseline.palettePref);
    setTextSizePref(baseline.textSizePref);
    setUiStyle(baseline.uiStyle);
    setNotifyChime(baseline.notifyChime);
    setNotifyBuzz(baseline.notifyBuzz);
    setReminderTime(baseline.reminderTime);
    setReminderEnabled(baseline.reminderEnabled);
    setWeeklySummaryEnabled(baseline.weeklySummaryEnabled);
    setWeeklySummaryDay(baseline.weeklySummaryDay);
    setWeeklySummaryTime(baseline.weeklySummaryTime);
    setQuietHoursStart(baseline.quietHoursStart);
    setQuietHoursEnd(baseline.quietHoursEnd);
    setTelegramEnabled(baseline.telegramEnabled);
    setBudgetAlertsEnabled(baseline.budgetAlertsEnabled);
    setDueRemindersEnabled(baseline.dueRemindersEnabled);
    setDueReminderDaysBefore([...baseline.dueReminderDaysBefore]);
    setUnusualAlertsEnabled(baseline.unusualAlertsEnabled);
    setUnusualAlertSensitivity(baseline.unusualAlertSensitivity);
    setUnusualAlertsPushEnabled(baseline.unusualAlertsPushEnabled);
    setReportDefaultTab(baseline.reportDefaultTab);
    setReportDefaultRange(baseline.reportDefaultRange);
    setReportVisibleCharts([...baseline.reportVisibleCharts]);
    setMonthlyReportEmailEnabled(baseline.monthlyReportEmailEnabled);
    setMonthlyIncome(baseline.monthlyIncome);
    setSavingsGoal(baseline.savingsGoal);
    setErrorMsg(null);
    setSavedNotice(false);
    applyDocumentUiPreferences(baseline.uiStyle, baseline.textSizePref);
  };

  const saveSettings = async () => {
    setErrorMsg(null);
    setSavedNotice(false);

    const apiTextSize: TextSizePreference =
      textSizePref === "small" ? "normal" : textSizePref;

    const parsed = settingsPatchSchema.safeParse({
      language,
      currency,
      number_format: numberFormat,
      timezone,
      week_start_day: weekStartDay,
      theme: themePref,
      palette: palettePref,
      text_size: apiTextSize,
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
      setTextSize(apiTextSize);

      try {
        window.localStorage.setItem(UI_STYLE_STORAGE_KEY, uiStyle);
        window.localStorage.setItem(
          NOTIFY_CHIME_STORAGE_KEY,
          notifyChime ? "true" : "false"
        );
        window.localStorage.setItem(
          NOTIFY_BUZZ_STORAGE_KEY,
          notifyBuzz ? "true" : "false"
        );
        if (textSizePref === "small") {
          window.localStorage.setItem(FINE_TEXT_SIZE_STORAGE_KEY, "small");
        } else {
          window.localStorage.removeItem(FINE_TEXT_SIZE_STORAGE_KEY);
        }
      } catch {
        // Ignore storage write error.
      }
      applyDocumentUiPreferences(uiStyle, textSizePref);

      if (notifyBuzz && typeof navigator !== "undefined" && navigator.vibrate) {
        try {
          navigator.vibrate(14);
        } catch {
          // Ignore unsupported vibrate call.
        }
      }

      setBaseline({
        language,
        currency,
        numberFormat,
        timezone,
        weekStartDay,
        themePref,
        palettePref,
        textSizePref,
        uiStyle,
        notifyChime,
        notifyBuzz,
        reminderTime,
        reminderEnabled,
        weeklySummaryEnabled,
        weeklySummaryDay,
        weeklySummaryTime,
        quietHoursStart,
        quietHoursEnd,
        telegramEnabled,
        budgetAlertsEnabled,
        dueRemindersEnabled,
        dueReminderDaysBefore: [...dueReminderDaysBefore],
        unusualAlertsEnabled,
        unusualAlertSensitivity,
        unusualAlertsPushEnabled,
        reportDefaultTab,
        reportDefaultRange,
        reportVisibleCharts: [...reportVisibleCharts],
        monthlyReportEmailEnabled,
        monthlyIncome,
        savingsGoal,
      });
      setPaletteTouched(false);
      setSavedNotice(true);
    } catch {
      setPalette(palettePref, { markPending: true });
      setErrorMsg(t("settings.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSettings();
  };

  // Helper labels (static translation lookups so EN/TA/HI test parity checks every key)
  const textSizeLabel = (sz: ExtendedTextSize) => {
    switch (sz) {
      case "small":
        return t("settings.hub.appearance.textSizeSmall");
      case "normal":
        return t("settings.hub.appearance.textSizeNormal");
      case "large":
        return t("settings.hub.appearance.textSizeLarge");
      case "xl":
        return t("settings.hub.appearance.textSizeXl");
    }
  };

  const uiStyleLabel = (st: UiStylePreset) => {
    switch (st) {
      case "rounded":
        return t("settings.hub.appearance.uiStyleRounded");
      case "soft":
        return t("settings.hub.appearance.uiStyleSoft");
      case "crisp":
        return t("settings.hub.appearance.uiStyleCrisp");
    }
  };

  const paletteLabel =
    palettePref === "gold" ? t("common.palettes.gold") : t("common.palettes.green");
  const themeModeLabel =
    themePref === "dark"
      ? t("common.themes.dark")
      : themePref === "system"
        ? t("common.themes.system")
        : t("common.themes.light");

  // Live dynamic Hub summary subtitles
  const appearanceSummary = `${paletteLabel} · ${themeModeLabel} · ${textSizeLabel(textSizePref)} · ${uiStyleLabel(uiStyle)}`;
  const languageSummary = `${LOCALE_LABELS[language].nativeName} · ${currency} · ${timezone}`;

  const notificationsSummary = React.useMemo(() => {
    const parts: string[] = [];
    if (reminderEnabled) {
      parts.push(
        t("settings.hub.notifications.summaryDailyAt", { time: reminderTime })
      );
    }
    if (weeklySummaryEnabled) {
      parts.push(t("settings.hub.notifications.summaryWeekly"));
    }
    if (parts.length > 0) return parts.join(" · ");
    if (budgetAlertsEnabled || dueRemindersEnabled || unusualAlertsEnabled) {
      return t("settings.hub.notifications.summaryAlertsOnly");
    }
    return t("settings.hub.notifications.summaryPaused");
  }, [
    budgetAlertsEnabled,
    dueRemindersEnabled,
    reminderEnabled,
    reminderTime,
    t,
    unusualAlertsEnabled,
    weeklySummaryEnabled,
  ]);

  const privacyLevelLabel = appLock.appLockEnabled
    ? t("settings.hub.privacy.levelProtected")
    : t("settings.hub.privacy.levelBalanced");

  const securityRowSubtitle = appLock.appLockEnabled
    ? t("settings.hub.privacy.lockStatusOn")
    : t("settings.securityLinkDesc");

  const slideAnimClass =
    slideDir === "backward" ? "mm-auth-slide-backward" : "mm-auth-slide-forward";

  const previewIsDark =
    themePref === "dark" ||
    (themePref === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches);

  const previewModeKey = `${palettePref}-${previewIsDark ? "dark" : "light"}`;

  const selectedLanguagePreview = LANGUAGE_LIVE_PREVIEW[language];
  const notificationsActivePreview =
    reminderEnabled ||
    weeklySummaryEnabled ||
    budgetAlertsEnabled ||
    dueRemindersEnabled ||
    unusualAlertsEnabled;

  return (
    <div
      className={`min-w-0 space-y-5 overflow-x-clip ${pendingChangesCount > 0 ? "pb-32" : "pb-6"}`}
      data-testid="settings-page-root"
    >
      {/* VIEW 0: MAIN SETTINGS HUB */}
      {view === "hub" && (
        <div
          key="hub"
          className={`space-y-5 ${slideDir === "backward" ? "mm-auth-slide-backward" : ""}`}
        >
          {/* Header: Circular < button + Settings title + muted subtitle */}
          <div className="flex items-center gap-3.5">
            <Link
              href="/"
              aria-label={t("settings.hub.backToDashboard")}
              className="mm-auth-press flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </Link>
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
                {t("settings.title")}
              </h1>
              <p className="text-xs text-muted-foreground">
                {t("settings.hub.subtitle")}
              </p>
            </div>
          </div>

          {savedNotice && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-primary/25 bg-accent px-4 py-2.5 text-xs font-semibold text-accent-foreground"
            >
              <Check className="size-4 text-primary" aria-hidden="true" />
              <span>{t("settings.savedSuccess")}</span>
            </div>
          )}

          {/* GROUP 1: PERSONALIZATION */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.groups.personalization")}
            </h2>
            <div className="card-soft-surface divide-y divide-border/70 overflow-hidden rounded-[22px] border border-border bg-card shadow-sm">
              <HubRowButton
                icon={Palette}
                title={t("settings.hub.rows.appearanceTitle")}
                subtitle={appearanceSummary}
                testId="settings-hub-appearance"
                onClick={() => openSubView("appearance", "settings-hub-appearance")}
              />
              <HubRowButton
                icon={Languages}
                title={t("settings.hub.rows.languageTitle")}
                subtitle={languageSummary}
                testId="settings-hub-language"
                onClick={() => openSubView("language", "settings-hub-language")}
              />
            </div>
          </section>

          {/* GROUP 2: ALERTS */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.groups.alerts")}
            </h2>
            <div className="card-soft-surface divide-y divide-border/70 overflow-hidden rounded-[22px] border border-border bg-card shadow-sm">
              <HubRowButton
                icon={BellRing}
                title={t("settings.hub.rows.notificationsTitle")}
                subtitle={notificationsSummary}
                testId="settings-hub-notifications"
                onClick={() =>
                  openSubView("notifications", "settings-hub-notifications")
                }
              />
            </div>
          </section>

          {/* GROUP 3: PRIVACY & SECURITY (also satisfies dedicated sub-page links test contract) */}
          <section
            className="space-y-2"
            data-testid="settings-more-pages-card"
            aria-label={t("settings.hub.groups.privacySecurity")}
          >
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.groups.privacySecurity")}
            </h2>
            <div className="card-soft-surface divide-y divide-border/70 overflow-hidden rounded-[22px] border border-border bg-card shadow-sm">
              <HubRowButton
                icon={Eye}
                title={t("settings.hub.rows.privacyTitle")}
                subtitle={privacyLevelLabel}
                testId="settings-hub-privacy"
                onClick={() => openSubView("privacy", "settings-hub-privacy")}
              />

              <Link
                href="/security"
                aria-label={t("nav.security")}
                aria-describedby="hub-security-desc"
                className="mm-auth-press flex min-h-[60px] w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span
                  className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary"
                  aria-hidden="true"
                >
                  <ShieldCheck className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">
                    {t("nav.security")}
                  </span>
                  <span
                    id="hub-security-desc"
                    className="block truncate text-xs text-muted-foreground"
                  >
                    {securityRowSubtitle}
                  </span>
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>

              <Link
                href="/household"
                aria-label={t("nav.household")}
                aria-describedby="hub-household-desc"
                className="mm-auth-press flex min-h-[60px] w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span
                  className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary"
                  aria-hidden="true"
                >
                  <Users className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">
                    {t("nav.household")}
                  </span>
                  <span
                    id="hub-household-desc"
                    className="block truncate text-xs text-muted-foreground"
                  >
                    {t("settings.householdLinkDesc")}
                  </span>
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>

              <Link
                href="/account"
                aria-label={t("nav.account")}
                aria-describedby="hub-account-desc"
                className="mm-auth-press flex min-h-[60px] w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span
                  className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary"
                  aria-hidden="true"
                >
                  <UserCog className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">
                    {t("nav.account")}
                  </span>
                  <span
                    id="hub-account-desc"
                    className="block truncate text-xs text-muted-foreground"
                  >
                    {t("settings.accountLinkDesc")}
                  </span>
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </section>

          {/* BOTTOM FEATURED SUMMARY ROW */}
          <section className="pt-1">
            <button
              type="button"
              data-testid="settings-hub-review"
              onClick={() => openSubView("review", "settings-hub-review")}
              className="mm-auth-press flex min-h-[68px] w-full cursor-pointer items-center gap-3.5 rounded-[22px] border border-primary/25 bg-accent/55 px-4 py-3.5 text-left shadow-sm transition-colors hover:bg-accent/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/15 text-primary"
                aria-hidden="true"
              >
                <Sparkles className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">
                  {t("settings.hub.rows.reviewTitle")}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {t("settings.hub.rows.reviewSubtitle")}
                </span>
              </span>
              <ChevronRight
                className="size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
            </button>
          </section>
        </div>
      )}

      {/* SUB-PAGE 1: APPEARANCE */}
      {view === "appearance" && (
        <div key="appearance" className={`space-y-5 ${slideAnimClass}`}>
          <SubPageHeader
            title={t("settings.hub.rows.appearanceTitle")}
            subtitle={appearanceSummary}
            backLabel={t("settings.hub.backToSettings")}
            onBack={handleBackToHub}
            backButtonRef={subBackButtonRef}
          />

          {/* Top Live Preview Card */}
          <div
            data-testid="settings-preview-appearance"
            data-theme-preview={previewModeKey}
            className="card-gold-surface overflow-hidden rounded-[22px] border border-border bg-card p-4 text-foreground shadow-sm transition-colors"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {t("settings.hub.appearance.previewSection")}
              </span>
              <span className="max-w-full truncate rounded-full bg-primary/12 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                {appearanceSummary}
              </span>
            </div>
            <div
              className={`border border-border bg-background/80 p-3.5 transition-all ${UI_STYLE_RADIUS_CLASS[uiStyle]} ${TEXT_SIZE_PREVIEW_CLASS[textSizePref]}`}
            >
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                {t("settings.hub.appearance.previewTitle")}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div
                  className={`flex min-h-10 flex-1 items-center border border-input bg-card px-3 font-medium text-foreground ${UI_STYLE_RADIUS_CLASS[uiStyle]}`}
                >
                  {t("settings.hub.appearance.previewInput")}
                </div>
                <span
                  className={`btn-gold-gradient inline-flex min-h-10 items-center justify-center px-4 font-semibold ${UI_STYLE_RADIUS_CLASS[uiStyle]}`}
                >
                  {t("settings.hub.appearance.previewCta")}
                </span>
              </div>
            </div>
          </div>

          {/* TEXT SIZE: 4-column segmented selector */}
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {t("settings.hub.appearance.textSizeHeader")}
              </h2>
              <span className="text-xs font-semibold text-primary">
                {textSizeLabel(textSizePref)}
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label={t("settings.hub.appearance.textSizeHeader")}
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            >
              {(
                [
                  { id: "small" as ExtendedTextSize, sampleClass: "text-xs" },
                  { id: "normal" as ExtendedTextSize, sampleClass: "text-sm" },
                  { id: "large" as ExtendedTextSize, sampleClass: "text-base" },
                  { id: "xl" as ExtendedTextSize, sampleClass: "text-lg" },
                ] as const
              ).map((opt) => {
                const selected = textSizePref === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid={`settings-text-size-${opt.id}`}
                    onClick={() => setTextSizePref(opt.id)}
                    className={`mm-auth-press flex min-h-[72px] cursor-pointer flex-col items-center justify-center gap-1 rounded-[16px] p-2.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selected
                        ? "border-[1.5px] border-primary bg-primary/10 text-primary"
                        : "border border-border bg-card text-foreground hover:bg-muted/50"
                    }`}
                  >
                    <span className={`font-bold leading-none ${opt.sampleClass}`}>
                      Aa
                    </span>
                    <span className="text-xs font-medium">{textSizeLabel(opt.id)}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* UI STYLE: 3 equal visual wireframe cards */}
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {t("settings.hub.appearance.uiStyleHeader")}
              </h2>
              <span className="text-xs font-semibold text-primary">
                {uiStyleLabel(uiStyle)}
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label={t("settings.hub.appearance.uiStyleHeader")}
              className="grid grid-cols-3 gap-2.5"
            >
              {(
                [
                  { id: "rounded" as UiStylePreset, boxRadius: "rounded-[14px]" },
                  { id: "soft" as UiStylePreset, boxRadius: "rounded-[8px]" },
                  { id: "crisp" as UiStylePreset, boxRadius: "rounded-[3px]" },
                ] as const
              ).map((opt) => {
                const selected = uiStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid={`settings-ui-style-${opt.id}`}
                    onClick={() => setUiStyle(opt.id)}
                    className={`mm-auth-press flex min-h-[82px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[16px] p-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selected
                        ? "border-[1.5px] border-primary bg-primary/10 text-primary"
                        : "border border-border bg-card text-foreground hover:bg-muted/50"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-7 w-12 items-center justify-center border-2 ${opt.boxRadius} ${
                        selected
                          ? "border-primary bg-primary/15"
                          : "border-muted-foreground/50 bg-background"
                      }`}
                    />
                    <span className="text-xs font-semibold">
                      {uiStyleLabel(opt.id)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* THEME MODE (Light / Dark / System) */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.appearance.themeModeHeader")}
            </h2>
            <div
              role="radiogroup"
              aria-label={t("settings.appearanceModeLabel")}
              className="grid grid-cols-3 gap-2"
            >
              {(
                [
                  { id: "light" as ThemePreference, icon: Sun },
                  { id: "dark" as ThemePreference, icon: Moon },
                  { id: "system" as ThemePreference, icon: Monitor },
                ] as const
              ).map((opt) => {
                const selected = themePref === opt.id;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setThemePref(opt.id)}
                    className={`mm-auth-press flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[16px] px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selected
                        ? "border-[1.5px] border-primary bg-primary/10 text-primary"
                        : "border border-border bg-card text-foreground hover:bg-muted/50"
                    }`}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span>{t(`common.themes.${opt.id}`)}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* COLOR PALETTE (Green / Gold) */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.appearance.paletteHeader")}
            </h2>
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
                    className={`mm-auth-press flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-[20px] p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selected
                        ? "border-[1.5px] border-primary bg-primary/10 text-foreground"
                        : "border border-border bg-card text-foreground hover:bg-muted/50"
                    }`}
                  >
                    <span
                      className={`flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-border ${opt.bgClass}`}
                      aria-hidden="true"
                    >
                      <span className={`size-4 rounded-full ${opt.dotClass}`} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{opt.title}</span>
                      <span className="block text-xs leading-snug text-muted-foreground">
                        {opt.desc}
                      </span>
                    </span>
                    {selected && (
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="size-3.5" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* ANIMATIONS (Device-local motion control) */}
          <section className="card-soft-surface space-y-2 rounded-[22px] border border-border bg-card p-4">
            <label htmlFor="set-animations" className="block text-sm font-semibold">
              {t("settings.animationsLabel")}
            </label>
            <select
              id="set-animations"
              data-testid="settings-animations-select"
              value={motionPreference}
              onChange={(e) => setMotionPreference(e.target.value as MotionPreference)}
              className="h-11 w-full rounded-[14px] border border-input bg-background px-3 text-sm"
            >
              {MOTION_PREFERENCE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {t(`settings.animationOptions.${opt}`)}
                </option>
              ))}
            </select>
            <p className="text-xs leading-snug text-muted-foreground">
              {t("settings.animationsHint")}
            </p>
          </section>
        </div>
      )}

      {/* SUB-PAGE 2: LANGUAGE & REGION */}
      {view === "language" && (
        <div key="language" className={`space-y-5 ${slideAnimClass}`}>
          <SubPageHeader
            title={t("settings.hub.rows.languageTitle")}
            subtitle={languageSummary}
            backLabel={t("settings.hub.backToSettings")}
            onBack={handleBackToHub}
            backButtonRef={subBackButtonRef}
          />

          {/* Top Live Greeting Preview Card */}
          <div
            data-testid="settings-preview-language"
            className="card-gold-surface rounded-[22px] border border-border bg-card px-5 py-7 text-center shadow-sm"
          >
            <p className="font-display text-3xl font-bold tracking-tight text-primary">
              {selectedLanguagePreview.greeting}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {selectedLanguagePreview.subtitle}
            </p>
          </div>

          {/* ALL LANGUAGES: Single grouped list with native + English subtitle + solid accent checkmark */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.language.allLanguagesHeader")}
            </h2>
            <div
              role="radiogroup"
              aria-label={t("common.language")}
              className="divide-y divide-border/70 overflow-hidden rounded-[22px] border border-border bg-card shadow-sm"
            >
              {SUPPORTED_LOCALES.map((code) => {
                const selected = language === code;
                const info = LOCALE_LABELS[code];
                return (
                  <button
                    key={code}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid={`settings-lang-${code}`}
                    onClick={() => setLanguage(code)}
                    className={`mm-auth-press flex min-h-[60px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                      selected ? "bg-primary/10" : "hover:bg-muted/45"
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-foreground">
                        {info.nativeName}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {info.englishName}
                      </span>
                    </span>
                    {selected && (
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="size-3.5 stroke-[2.5]" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* REGIONAL & CURRENCY SETTINGS */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.language.regionalHeader")}
            </h2>
            <div className="card-soft-surface grid min-w-0 gap-3 rounded-[22px] border border-border bg-card p-4 sm:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="set-curr" className="mb-1 block text-xs font-medium">
                  {t("settings.currencyLabel")}
                </label>
                <select
                  id="set-curr"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="h-11 w-full rounded-[14px] border border-input bg-background px-3 text-sm"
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
                  className="h-11 w-full rounded-[14px] border border-input bg-background px-3 text-sm"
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
                  className="h-11 w-full rounded-[14px] border border-input bg-background px-3 text-sm"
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
                  className="h-11 w-full rounded-[14px] border border-input bg-background px-3 text-sm"
                >
                  {(["monday", "sunday", "saturday"] as const).map((day) => (
                    <option key={day} value={day}>
                      {t(`settings.weekDays.${day}`)}
                    </option>
                  ))}
                </select>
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
                  className="h-11 w-full rounded-[14px] border border-input bg-background px-3 font-mono text-sm"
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
                  className="h-11 w-full rounded-[14px] border border-input bg-background px-3 font-mono text-sm"
                />
              </div>
            </div>
          </section>

          {/* CATEGORIES */}
          <section
            id="categories"
            className="card-soft-surface space-y-3 rounded-[22px] border border-border bg-card p-4"
          >
            <div>
              <h2 className="text-base font-semibold">
                {t("settings.categoriesTitle")}
              </h2>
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
        </div>
      )}

      {/* SUB-PAGE 3: NOTIFICATIONS & ALERTS */}
      {view === "notifications" && (
        <div key="notifications" className={`space-y-5 ${slideAnimClass}`}>
          <SubPageHeader
            title={t("settings.hub.rows.notificationsTitle")}
            subtitle={notificationsSummary}
            backLabel={t("settings.hub.backToSettings")}
            onBack={handleBackToHub}
            backButtonRef={subBackButtonRef}
          />

          {/* Top Live Notification Preview Banner */}
          <div
            data-testid="settings-preview-notifications"
            data-active={notificationsActivePreview ? "true" : "false"}
            className={`card-gold-surface rounded-[22px] border p-4 shadow-sm transition-all ${
              notificationsActivePreview
                ? "border-primary/35 bg-card opacity-100"
                : "border-border bg-card opacity-60"
            }`}
          >
            <div className="flex items-start gap-3">
              <span
                className={`flex size-10 shrink-0 items-center justify-center rounded-[12px] ${
                  notificationsActivePreview
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground"
                }`}
                aria-hidden="true"
              >
                <Bell className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {t("settings.hub.notifications.bannerAppTitle")}
                  </span>
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {t("settings.hub.notifications.bannerNow")}
                  </span>
                </div>
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                  {notificationsActivePreview
                    ? t("settings.hub.notifications.bannerPreviewActive")
                    : t("settings.hub.notifications.bannerPreviewPaused")}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                      notificationsActivePreview && notifyChime
                        ? "border-primary/40 bg-primary/12 text-primary"
                        : "border-border bg-muted/60 text-muted-foreground"
                    }`}
                  >
                    <Volume2 className="size-3" aria-hidden="true" />
                    <span>{t("settings.hub.notifications.pillChime")}</span>
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                      notificationsActivePreview && notifyBuzz
                        ? "border-primary/40 bg-primary/12 text-primary"
                        : "border-border bg-muted/60 text-muted-foreground"
                    }`}
                  >
                    <Vibrate className="size-3" aria-hidden="true" />
                    <span>{t("settings.hub.notifications.pillBuzz")}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* DELIVERY, CHIME, BUZZ & SCHEDULE */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.notifications.deliveryHeader")}
            </h2>
            <div className="card-soft-surface space-y-3 rounded-[22px] border border-border bg-card p-3 sm:p-4">
              <PillSwitch
                label={t("onboarding.enableRemindersToggle")}
                checked={reminderEnabled}
                onChange={setReminderEnabled}
              />

              <div className="grid min-w-0 gap-3 px-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="set-rem-time"
                    className="mb-1 block text-xs font-medium"
                  >
                    {t("onboarding.reminderTimeLabel")}
                  </label>
                  <input
                    id="set-rem-time"
                    type="time"
                    value={reminderTime}
                    onChange={(e) => setReminderTime(e.target.value)}
                    className="h-11 w-full rounded-[14px] border border-input bg-background px-3 font-mono text-sm"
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
                    className="h-11 w-full rounded-[14px] border border-input bg-background px-3 font-mono text-sm"
                  />
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <label
                    htmlFor="set-quiet-end"
                    className="mb-1 block text-xs font-medium"
                  >
                    {t("settings.quietHoursEndLabel")}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="set-quiet-end"
                      type="time"
                      value={quietHoursEnd}
                      onChange={(e) => setQuietHoursEnd(e.target.value)}
                      className="h-11 min-w-0 flex-1 rounded-[14px] border border-input bg-background px-3 font-mono text-sm"
                    />
                    {(quietHoursStart || quietHoursEnd) && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuietHoursStart("");
                          setQuietHoursEnd("");
                        }}
                        className="min-h-11 shrink-0 cursor-pointer rounded-[14px] border border-border bg-background px-3 text-xs font-medium hover:bg-muted"
                      >
                        {t("common.clear")}
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {t("settings.quietHoursHint")}
                  </p>
                </div>
              </div>

              <div className="border-t border-border/70 pt-2">
                <PillSwitch
                  label={t("settings.hub.notifications.chimeToggle")}
                  description={t("settings.hub.notifications.chimeDesc")}
                  checked={notifyChime}
                  testId="settings-notify-chime-toggle"
                  onChange={setNotifyChime}
                />
                <PillSwitch
                  label={t("settings.hub.notifications.buzzToggle")}
                  description={t("settings.hub.notifications.buzzDesc")}
                  checked={notifyBuzz}
                  testId="settings-notify-buzz-toggle"
                  onChange={setNotifyBuzz}
                />
              </div>

              <div className="border-t border-border/70 pt-2">
                <PillSwitch
                  label={t("settings.weeklySummaryToggle")}
                  checked={weeklySummaryEnabled}
                  testId="weekly-summary-toggle"
                  onChange={setWeeklySummaryEnabled}
                />
                <div className="mt-2 grid min-w-0 gap-3 px-2 sm:grid-cols-2">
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
                      onChange={(e) =>
                        setWeeklySummaryDay(e.target.value as WeekdayOption)
                      }
                      className="h-11 w-full rounded-[14px] border border-input bg-background px-3 text-sm"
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
                      className="h-11 w-full rounded-[14px] border border-input bg-background px-3 font-mono text-sm"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* SMART ALERTS & REPORTS */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.notifications.smartAlertsHeader")}
            </h2>
            <div className="card-soft-surface space-y-3 rounded-[22px] border border-border bg-card p-3 sm:p-4">
              <PillSwitch
                label={t("decisions.budgetAlertsToggle")}
                description={t("decisions.budgetAlertsHint")}
                checked={budgetAlertsEnabled}
                testId="budget-alerts-toggle"
                onChange={setBudgetAlertsEnabled}
              />

              <PillSwitch
                label={t("decisions.dueRemindersToggle")}
                description={t("decisions.dueRemindersHint")}
                checked={dueRemindersEnabled}
                testId="due-reminders-toggle"
                onChange={setDueRemindersEnabled}
              />

              {dueRemindersEnabled && (
                <div className="space-y-1.5 px-2 pb-1">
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
                          className={`min-h-11 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                            selected
                              ? "border-[1.5px] border-primary bg-primary/12 text-primary"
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

              <div className="border-t border-border/70 pt-2">
                <PillSwitch
                  label={t("alerts.settingsEnabledToggle")}
                  description={t("alerts.settingsEnabledHint")}
                  checked={unusualAlertsEnabled}
                  testId="unusual-alerts-toggle"
                  onChange={setUnusualAlertsEnabled}
                />

                <div className="space-y-1.5 px-2 py-2">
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
                          className={`min-h-11 cursor-pointer rounded-full px-4 text-xs font-semibold transition-colors ${
                            selected
                              ? "border-[1.5px] border-primary bg-primary/12 text-primary"
                              : "border border-border bg-background text-foreground hover:bg-muted"
                          }`}
                        >
                          {t(`alerts.sensitivity.${level}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <PillSwitch
                  label={t("alerts.settingsPushToggle")}
                  description={t("alerts.settingsPushHint")}
                  checked={unusualAlertsPushEnabled}
                  testId="unusual-alerts-push-toggle"
                  onChange={setUnusualAlertsPushEnabled}
                />
              </div>

              <div
                id="reports"
                className="space-y-3 border-t border-border/70 px-2 pt-3"
              >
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
                      className="h-11 w-full rounded-[14px] border border-input bg-background px-3 text-sm"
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
                      className="h-11 w-full rounded-[14px] border border-input bg-background px-3 text-sm"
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

                <PillSwitch
                  label={t("reports.settingsMonthlyEmailToggle")}
                  description={
                    canScheduleMonthlyEmail
                      ? t("reports.settingsMonthlyEmailHint")
                      : t("settings.monthlyReportPremiumLock")
                  }
                  checked={canScheduleMonthlyEmail ? monthlyReportEmailEnabled : false}
                  disabled={!canScheduleMonthlyEmail}
                  testId="monthly-report-email-toggle"
                  onChange={setMonthlyReportEmailEnabled}
                  badge={
                    !canScheduleMonthlyEmail ? (
                      <span
                        data-testid="monthly-report-premium-badge"
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"
                      >
                        <Lock className="size-3" aria-hidden="true" />
                        <span>{t("account.plans.premium")}</span>
                      </span>
                    ) : undefined
                  }
                />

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
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[14px] border border-border bg-background px-4 text-xs font-semibold hover:bg-muted disabled:opacity-50"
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
          </section>

          {/* PUSH DEVICES & TELEGRAM */}
          <section
            id="notifications"
            className="card-soft-surface space-y-4 rounded-[22px] border border-border bg-card p-4"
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
                    <PillSwitch
                      label={t("settings.telegramToggle")}
                      checked={telegramEnabled}
                      onChange={setTelegramEnabled}
                    />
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
        </div>
      )}

      {/* SUB-PAGE 4: PRIVACY & DATA */}
      {view === "privacy" && (
        <div key="privacy" className={`space-y-5 ${slideAnimClass}`}>
          <SubPageHeader
            title={t("settings.hub.rows.privacyTitle")}
            subtitle={privacyLevelLabel}
            backLabel={t("settings.hub.backToSettings")}
            onBack={handleBackToHub}
            backButtonRef={subBackButtonRef}
          />

          {/* Top Live Privacy Level Card */}
          <div
            data-testid="settings-preview-privacy"
            className="card-gold-surface rounded-[22px] border border-primary/25 bg-card p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {t("settings.hub.privacy.levelLabel")}
                </span>
                <p className="font-display text-2xl font-bold text-primary">
                  {privacyLevelLabel}
                </p>
              </div>
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/15 text-primary">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {appLock.appLockEnabled
                ? t("settings.hub.privacy.levelDescProtected")
                : t("settings.hub.privacy.levelDescBalanced")}
            </p>
          </div>

          {/* REAL PRIVACY & DATA POSTURE */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.privacy.postureHeader")}
            </h2>
            <div className="card-soft-surface divide-y divide-border/70 overflow-hidden rounded-[22px] border border-border bg-card shadow-sm">
              <Link
                href="/security"
                className="mm-auth-press flex min-h-[60px] items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-muted/45"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary">
                  <Lock className="size-[18px]" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">
                    {t("settings.hub.privacy.lockStatusTitle")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {appLock.appLockEnabled
                      ? t("settings.hub.privacy.lockStatusOn")
                      : t("settings.hub.privacy.lockStatusOff")}
                  </span>
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>

              <Link
                href="/household"
                className="mm-auth-press flex min-h-[60px] items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-muted/45"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary">
                  <Users className="size-[18px]" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">
                    {t("settings.hub.privacy.privateEntriesTitle")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t("settings.hub.privacy.privateEntriesDesc")}
                  </span>
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>

              <div className="flex min-h-[60px] items-center gap-3.5 px-4 py-3.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary">
                  <Smartphone className="size-[18px]" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">
                    {t("settings.hub.privacy.localFirstTitle")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("settings.hub.privacy.localFirstDesc")}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <ExportCard
            transactions={workspace.transactions}
            categories={workspace.categories}
            currency={currency}
            numberFormat={numberFormat}
            todayDate={getLocalDateKeyInTimezone(new Date(), timezone)}
          />

          {/* POLICIES & HELP */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {t("settings.hub.privacy.documentsHeader")}
            </h2>
            <div className="card-soft-surface divide-y divide-border/70 overflow-hidden rounded-[22px] border border-border bg-card shadow-sm">
              <Link
                href="/privacy"
                className="flex min-h-[54px] items-center gap-3.5 px-4 py-3 transition-colors hover:bg-muted/45"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary">
                  <ShieldCheck className="size-4" aria-hidden="true" />
                </span>
                <span className="flex-1 text-sm font-medium text-foreground">
                  {t("common.privacyPolicy")}
                </span>
                <ChevronRight
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
              <Link
                href="/terms"
                className="flex min-h-[54px] items-center gap-3.5 px-4 py-3 transition-colors hover:bg-muted/45"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary">
                  <FileText className="size-4" aria-hidden="true" />
                </span>
                <span className="flex-1 text-sm font-medium text-foreground">
                  {t("common.termsOfService")}
                </span>
                <ChevronRight
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
              <Link
                href="/help"
                className="flex min-h-[54px] items-center gap-3.5 px-4 py-3 transition-colors hover:bg-muted/45"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary">
                  <HelpCircle className="size-4" aria-hidden="true" />
                </span>
                <span className="flex-1 text-sm font-medium text-foreground">
                  {t("nav.helpSupport")}
                </span>
                <ChevronRight
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </section>
        </div>
      )}

      {/* SUB-PAGE 5: YOUR EXPERIENCE (SUMMARY & REVIEW) */}
      {view === "review" && (
        <form
          key="review"
          onSubmit={handleSaveFormSubmit}
          className={`space-y-5 ${slideAnimClass}`}
        >
          <SubPageHeader
            title={t("settings.hub.review.title")}
            subtitle={t("settings.hub.review.subtitle")}
            backLabel={t("settings.hub.backToSettings")}
            onBack={handleBackToHub}
            backButtonRef={subBackButtonRef}
          />

          <div
            data-testid="settings-preview-review"
            className="card-gold-surface rounded-[22px] border border-primary/25 bg-card p-4 shadow-sm"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" aria-hidden="true" />
                <span className="text-sm font-semibold text-foreground">
                  {t("settings.hub.review.summaryCardTitle")}
                </span>
              </div>
              <span className="rounded-full bg-primary/12 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                {pendingChangesCount === 0
                  ? t("settings.hub.review.allSavedHint")
                  : pendingChangesCount === 1
                    ? t("settings.hub.floatingBar.oneChange")
                    : t("settings.hub.floatingBar.manyChanges", {
                        count: pendingChangesCount,
                      })}
              </span>
            </div>

            <div className="divide-y divide-border/70 rounded-2xl border border-border bg-background/70">
              {(
                [
                  {
                    key: "appearance",
                    icon: Palette,
                    label: t("settings.hub.rows.appearanceTitle"),
                    summary: appearanceSummary,
                  },
                  {
                    key: "language",
                    icon: Globe,
                    label: t("settings.hub.rows.languageTitle"),
                    summary: languageSummary,
                  },
                  {
                    key: "notifications",
                    icon: BellRing,
                    label: t("settings.hub.rows.notificationsTitle"),
                    summary: notificationsSummary,
                  },
                  {
                    key: "privacy",
                    icon: Eye,
                    label: t("settings.hub.rows.privacyTitle"),
                    summary: privacyLevelLabel,
                  },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-3 px-3.5 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground">
                          {item.label}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {item.summary}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openSubView(item.key)}
                      className="min-h-9 shrink-0 cursor-pointer rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
                    >
                      {t("settings.hub.review.editSection")}
                    </button>
                  </div>
                );
              })}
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="btn-gold-gradient inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[14px] px-5 text-sm font-semibold disabled:opacity-60"
            >
              {saving && (
                <LoaderCircle
                  className="size-4 motion-safe:animate-spin"
                  aria-hidden="true"
                />
              )}
              <span>{saving ? t("common.saving") : t("common.save")}</span>
            </button>
            {pendingChangesCount > 0 && (
              <button
                type="button"
                onClick={handleDiscard}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[14px] border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>{t("settings.hub.floatingBar.discard")}</span>
              </button>
            )}
          </div>
        </form>
      )}

      {/* INLINE ERROR / STATUS FEEDBACK FOR SUB-PAGES */}
      {view !== "hub" && view !== "review" && (errorMsg || savedNotice) && (
        <div className="space-y-2">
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
        </div>
      )}

      {/* FLOATING UNSAVED-CHANGES PILL BAR */}
      {pendingChangesCount > 0 && (
        <div
          data-testid="settings-floating-save-bar"
          role="region"
          aria-label={t("settings.hub.floatingBar.review")}
          className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+5.25rem)] z-40 flex justify-center px-3 md:bottom-6"
        >
          <div className="mm-floating-unsaved pointer-events-auto flex w-full max-w-md items-center justify-between gap-2 rounded-full border border-border bg-card/95 px-4 py-2 shadow-xl backdrop-blur-md">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="size-2.5 shrink-0 rounded-full bg-primary motion-safe:animate-pulse"
                aria-hidden="true"
              />
              <span className="truncate text-xs font-semibold text-foreground">
                {pendingChangesCount === 1
                  ? t("settings.hub.floatingBar.oneChange")
                  : t("settings.hub.floatingBar.manyChanges", {
                      count: pendingChangesCount,
                    })}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                data-testid="settings-floating-discard"
                onClick={handleDiscard}
                className="mm-auth-press min-h-9 cursor-pointer rounded-full px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {t("settings.hub.floatingBar.discard")}
              </button>
              {view !== "review" && (
                <button
                  type="button"
                  data-testid="settings-floating-review"
                  onClick={() => openSubView("review")}
                  className="mm-auth-press hidden min-h-9 cursor-pointer items-center rounded-full border border-border bg-background px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted sm:inline-flex"
                >
                  {t("settings.hub.floatingBar.review")}
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                data-testid="settings-floating-save"
                onClick={() => void saveSettings()}
                className="btn-gold-gradient mm-auth-press inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-60"
              >
                {saving && (
                  <LoaderCircle
                    className="size-3.5 motion-safe:animate-spin"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {saving ? t("common.saving") : t("settings.hub.floatingBar.saveNow")}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
