"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  LoaderCircle,
  Smartphone,
} from "lucide-react";
import { APP_CONFIG, SUPPORTED_LOCALES, type AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import { SUPPORTED_CURRENCIES, type NumberFormatMode } from "@/lib/format/currency";
import { COMMON_TIMEZONES, detectDeviceTimezone } from "@/lib/datetime/timezone";
import { subscribeBrowserToPush } from "@/lib/push/client-subscribe";
import { useI18n } from "@/components/providers/i18n-provider";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import type { LocalSettings } from "@/lib/offline/db";
import { AppShell } from "@/components/layout/app-shell";
import { CategoryManager } from "@/components/categories/category-manager";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function OnboardingWizard({
  userId,
  userEmail,
  initialSettings,
}: {
  userId: string;
  userEmail: string | null;
  initialSettings: LocalSettings | null;
}) {
  const router = useRouter();
  const { locale, setLocale, t } = useI18n();
  const workspace = useWorkspaceData(userId, initialSettings);

  const [step, setStep] = React.useState(1);
  const [language, setLanguage] = React.useState<AppLocale>(
    initialSettings?.language ?? locale
  );
  const [currency, setCurrency] = React.useState<string>(
    initialSettings?.currency ?? APP_CONFIG.defaultCurrency
  );
  const [numberFormat, setNumberFormat] = React.useState<NumberFormatMode>(
    initialSettings?.number_format ?? "auto"
  );
  const [timezoneOverride, setTimezoneOverride] = React.useState<string | null>(null);
  const isClient = React.useSyncExternalStore(
    React.useCallback(() => () => {}, []),
    () => true,
    () => false
  );
  const timezone =
    timezoneOverride ??
    initialSettings?.timezone ??
    (isClient ? detectDeviceTimezone() : APP_CONFIG.defaultTimezone);
  const [monthlyIncome, setMonthlyIncome] = React.useState<string>(
    initialSettings?.monthly_income ?? ""
  );
  const [savingsGoal, setSavingsGoal] = React.useState<string>(
    initialSettings?.monthly_savings_goal ?? ""
  );
  const [reminderTime, setReminderTime] = React.useState<string>(
    initialSettings?.reminder_time?.slice(0, 5) ?? APP_CONFIG.defaultReminderTime
  );
  const [reminderEnabled, setReminderEnabled] = React.useState<boolean>(
    initialSettings?.reminder_enabled ?? false
  );
  const [notificationsConsent, setNotificationsConsent] =
    React.useState<boolean>(false);
  const [installPrompt, setInstallPrompt] =
    React.useState<BeforeInstallPromptEvent | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  const handleLanguageChange = (next: AppLocale) => {
    setLanguage(next);
    setLocale(next);
  };

  const handleRequestNotifications = async (checked: boolean) => {
    setNotificationsConsent(checked);
    setReminderEnabled(checked);
    if (checked && typeof Notification !== "undefined") {
      try {
        const perm =
          Notification.permission === "granted"
            ? "granted"
            : await Notification.requestPermission();
        if (perm === "granted") {
          void subscribeBrowserToPush();
        }
      } catch {
        // Ignore browser permission rejection
      }
    }
  };

  const handleFinish = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language,
          currency,
          number_format: numberFormat,
          timezone,
          monthly_income: monthlyIncome.trim() || null,
          monthly_savings_goal: savingsGoal.trim() || null,
          reminder_time: reminderTime,
          reminder_enabled: reminderEnabled,
          notifications_consent: notificationsConsent,
        }),
      });
      if (!res.ok) {
        setErrorMsg(t("onboarding.saveError"));
        return;
      }
      router.push("/add");
      router.refresh();
    } catch {
      setErrorMsg(t("onboarding.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const tzOptions = React.useMemo(() => {
    const set = new Set<string>(COMMON_TIMEZONES);
    if (timezone) set.add(timezone);
    return [...set];
  }, [timezone]);

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      timezone={initialSettings?.timezone ?? null}
      serverPalette={initialSettings?.palette ?? null}
    >
      <div className="mx-auto max-w-xl space-y-5">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            {t("onboarding.stepOf", { step, total: 4 })}
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
            {t("onboarding.title")}
          </h1>
          <div className="grid grid-cols-4 gap-2 pt-2">
            {[1, 2, 3, 4].map((s) => (
              <div
                key={s}
                className={`h-2 rounded-full transition-colors ${
                  s <= step ? "bg-primary" : "bg-muted"
                }`}
              />
            ))}
          </div>
        </div>

        {workspace.loading ? (
          <div className="flex min-h-48 items-center justify-center rounded-3xl border border-border bg-card p-6">
            <LoaderCircle
              className="size-6 text-primary motion-safe:animate-spin"
              aria-hidden="true"
            />
          </div>
        ) : (
          <section className="card-gold-surface space-y-5 rounded-3xl bg-card p-5">
            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">
                    {t("onboarding.step1Title")}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {t("onboarding.step1Subtitle")}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="onb-language"
                    className="mb-1.5 block text-xs font-medium"
                  >
                    {t("common.language")}
                  </label>
                  <select
                    id="onb-language"
                    value={language}
                    onChange={(e) => handleLanguageChange(e.target.value as AppLocale)}
                    className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {SUPPORTED_LOCALES.map((code) => (
                      <option key={code} value={code}>
                        {LOCALE_LABELS[code].nativeName} (
                        {LOCALE_LABELS[code].englishName})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="onb-currency"
                    className="mb-1.5 block text-xs font-medium"
                  >
                    {t("settings.currencyLabel")}
                  </label>
                  <select
                    id="onb-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.symbol} · {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="onb-numfmt"
                    className="mb-1.5 block text-xs font-medium"
                  >
                    {t("settings.numberFormatLabel")}
                  </label>
                  <select
                    id="onb-numfmt"
                    value={numberFormat}
                    onChange={(e) =>
                      setNumberFormat(e.target.value as NumberFormatMode)
                    }
                    className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="auto">{t("home.numberFormat.auto")}</option>
                    <option value="indian">{t("home.numberFormat.indian")}</option>
                    <option value="standard">{t("home.numberFormat.standard")}</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="onb-tz" className="mb-1.5 block text-xs font-medium">
                    {t("settings.timezoneLabel")}
                  </label>
                  <select
                    id="onb-tz"
                    value={timezone}
                    onChange={(e) => setTimezoneOverride(e.target.value)}
                    className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {tzOptions.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">
                    {t("onboarding.step2Title")}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {t("onboarding.step2Subtitle")}
                  </p>
                </div>

                <CategoryManager
                  categories={workspace.categories}
                  onCategoriesChange={workspace.setCategories}
                />
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">
                    {t("onboarding.step3Title")}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {t("onboarding.step3Subtitle")}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="onb-income"
                    className="mb-1.5 block text-xs font-medium"
                  >
                    {t("onboarding.monthlyIncomeLabel")}
                  </label>
                  <input
                    id="onb-income"
                    type="text"
                    inputMode="decimal"
                    value={monthlyIncome}
                    onChange={(e) => setMonthlyIncome(e.target.value)}
                    placeholder="0"
                    className="h-12 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div>
                  <label
                    htmlFor="onb-goal"
                    className="mb-1.5 block text-xs font-medium"
                  >
                    {t("onboarding.savingsGoalLabel")}
                  </label>
                  <input
                    id="onb-goal"
                    type="text"
                    inputMode="decimal"
                    value={savingsGoal}
                    onChange={(e) => setSavingsGoal(e.target.value)}
                    placeholder="0"
                    className="h-12 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div>
                  <label
                    htmlFor="onb-reminder-time"
                    className="mb-1.5 block text-xs font-medium"
                  >
                    {t("onboarding.reminderTimeLabel")}
                  </label>
                  <input
                    id="onb-reminder-time"
                    type="time"
                    value={reminderTime}
                    onChange={(e) => setReminderTime(e.target.value)}
                    className="h-12 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">
                    {t("onboarding.step4Title")}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {t("onboarding.step4Subtitle")}
                  </p>
                </div>

                <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl border border-border bg-muted/30 p-3.5">
                  <input
                    type="checkbox"
                    checked={notificationsConsent}
                    onChange={(e) => void handleRequestNotifications(e.target.checked)}
                    className="mt-1 size-5 accent-primary"
                  />
                  <div className="space-y-0.5">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <Bell className="size-4 text-primary" aria-hidden="true" />
                      {t("onboarding.enableRemindersToggle")}
                    </span>
                    <p className="text-xs text-muted-foreground">
                      {t("onboarding.notificationsConsentLabel")}
                    </p>
                  </div>
                </label>

                <div className="rounded-2xl border border-border bg-muted/30 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <Smartphone className="size-4 text-primary" aria-hidden="true" />
                    <span>{t("onboarding.installAppTitle")}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("onboarding.installAppHint")}
                  </p>
                  {installPrompt ? (
                    <button
                      type="button"
                      onClick={() => void installPrompt.prompt()}
                      className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t("onboarding.installAppButton")}
                    </button>
                  ) : (
                    <Link
                      href="/install"
                      className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t("push.installGuideLink")}
                    </Link>
                  )}
                </div>
              </div>
            )}

            {errorMsg && (
              <p
                role="alert"
                className="rounded-xl bg-expense-muted px-3 py-2 text-xs font-medium text-expense"
              >
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => s - 1)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  <span>{t("common.back")}</span>
                </button>
              ) : (
                <span />
              )}

              {step < 4 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => s + 1)}
                  className="btn-gold-gradient inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{t("common.continue")}</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleFinish()}
                  className="btn-gold-gradient inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {saving ? (
                    <LoaderCircle
                      className="size-4 motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Check className="size-4" aria-hidden="true" />
                  )}
                  <span>{t("onboarding.finishButton")}</span>
                </button>
              )}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
