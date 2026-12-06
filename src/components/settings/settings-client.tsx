"use client";

import * as React from "react";
import Link from "next/link";
import { Check, LoaderCircle, ShieldCheck } from "lucide-react";
import { APP_CONFIG, SUPPORTED_LOCALES, type AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n";
import { SUPPORTED_CURRENCIES, type NumberFormatMode } from "@/lib/format/currency";
import { COMMON_TIMEZONES } from "@/lib/datetime/timezone";
import type { LocalSettings } from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { settingsPatchSchema } from "@/lib/validation/phase1";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  useTheme,
  type TextSizePreference,
  type ThemePalette,
  type ThemePreference,
} from "@/components/providers/theme-provider";
import { AppShell } from "@/components/layout/app-shell";
import { CategoryManager } from "@/components/categories/category-manager";

export function SettingsClient({
  userId,
  userEmail,
  initialSettings,
}: {
  userId: string;
  userEmail: string | null;
  initialSettings: LocalSettings | null;
}) {
  const workspace = useWorkspaceData(userId, initialSettings);

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      timezone={workspace.settings?.timezone ?? initialSettings?.timezone ?? null}
    >
      <SettingsBody initialSettings={initialSettings} workspace={workspace} />
    </AppShell>
  );
}

function SettingsBody({
  initialSettings,
  workspace,
}: {
  initialSettings: LocalSettings | null;
  workspace: ReturnType<typeof useWorkspaceData>;
}) {
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme, palette, setPalette, textSize, setTextSize } = useTheme();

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
  const [textSizePref, setTextSizePref] = React.useState<TextSizePreference>(
    effective?.text_size ?? textSize
  );
  const [reminderTime, setReminderTime] = React.useState(
    effective?.reminder_time?.slice(0, 5) ?? APP_CONFIG.defaultReminderTime
  );
  const [reminderEnabled, setReminderEnabled] = React.useState(
    effective?.reminder_enabled ?? false
  );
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
      text_size: textSizePref,
      reminder_time: reminderTime,
      reminder_enabled: reminderEnabled,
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
      workspace.setSettings(body.settings);
      setLocale(language);
      setTheme(themePref);
      setTextSize(textSizePref);
      setSavedNotice(true);
    } catch {
      setErrorMsg(t("settings.saveError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold tracking-tight">
          {t("settings.title")}
        </h1>
        <Link
          href="/privacy"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
        >
          <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
          <span>{t("common.privacyPolicy")}</span>
        </Link>
      </div>

      <form
        onSubmit={handleSaveSettings}
        className="card-gold-surface space-y-4 rounded-3xl bg-card p-4 sm:p-5"
      >
        <h2 className="text-base font-semibold">{t("settings.preferencesTitle")}</h2>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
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

          <div>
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

          <div>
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

          <div>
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

          <div>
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

          <div>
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

          <div className="sm:col-span-2">
            <p className="mb-1.5 text-xs font-medium">
              {t("settings.colorThemeLabel")}
            </p>
            <div
              role="group"
              aria-label={t("settings.colorThemeLabel")}
              className="grid gap-2.5 sm:grid-cols-2"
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
                    onClick={() => setPalette(opt.id)}
                    className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
                      <span className="block truncate text-xs opacity-80">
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

          <div>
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

          <div>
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

          <div>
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

          <div>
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

        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-medium">
          <input
            type="checkbox"
            checked={reminderEnabled}
            onChange={(e) => setReminderEnabled(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span>{t("onboarding.enableRemindersToggle")}</span>
        </label>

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
          <div className="flex min-h-32 items-center justify-center">
            <LoaderCircle
              className="size-5 text-primary motion-safe:animate-spin"
              aria-hidden="true"
            />
          </div>
        ) : (
          <CategoryManager
            categories={workspace.categories}
            onCategoriesChange={workspace.setCategories}
          />
        )}
      </section>
    </div>
  );
}
