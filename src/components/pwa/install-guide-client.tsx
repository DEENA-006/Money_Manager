"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BellRing,
  CheckCircle2,
  Download,
  Laptop,
  PlusSquare,
  Share,
  Smartphone,
  WifiOff,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { useI18n } from "@/components/providers/i18n-provider";
import type { ThemePalette } from "@/components/providers/theme-provider";
import { triggerInstallPrompt, usePwaInstallState } from "@/lib/pwa/install-prompt";

interface InstallGuideClientProps {
  userId?: string | null;
  userEmail?: string | null;
  displayName?: string | null;
  timezone?: string | null;
  serverPalette?: ThemePalette | null;
}

export function InstallGuideClient({
  userId = null,
  userEmail = null,
  displayName = null,
  timezone = null,
  serverPalette = null,
}: InstallGuideClientProps) {
  const { t } = useI18n();
  const pwa = usePwaInstallState();
  const [installFeedback, setInstallFeedback] = React.useState<string | null>(null);

  const handleInstallClick = async () => {
    const outcome = await triggerInstallPrompt();
    if (outcome === "accepted") {
      setInstallFeedback(t("installGuide.installedSuccess"));
    } else if (outcome === "dismissed") {
      setInstallFeedback(t("installGuide.installDismissed"));
    } else {
      setInstallFeedback(t("installGuide.installUseBrowserMenu"));
    }
  };

  const content = (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">
            {t("installGuide.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("installGuide.subtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {userId ? (
            <Link
              href="/settings"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{t("installGuide.backToSettings")}</span>
            </Link>
          ) : (
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{t("auth.signInButton")}</span>
            </Link>
          )}
        </div>
      </div>

      {/* Status card */}
      <section className="card-soft-surface rounded-3xl bg-card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
              {pwa.isInstalled ? (
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              ) : (
                <Download className="h-6 w-6" aria-hidden="true" />
              )}
            </div>
            <div>
              <p className="text-base font-bold text-foreground">
                {pwa.isInstalled
                  ? t("installGuide.statusInstalledTitle")
                  : t("installGuide.statusBrowserTitle")}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {pwa.isInstalled
                  ? t("installGuide.statusInstalledDesc")
                  : t("installGuide.statusBrowserDesc")}
              </p>
            </div>
          </div>

          {!pwa.isInstalled && pwa.canPromptInstall ? (
            <button
              type="button"
              onClick={handleInstallClick}
              data-testid="install-app-trigger"
              className="btn-gold-gradient inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold shadow-sm hover:opacity-95"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t("installGuide.installButton")}</span>
            </button>
          ) : null}
        </div>

        {installFeedback ? (
          <p className="mt-3 rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium text-foreground">
            {installFeedback}
          </p>
        ) : null}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Android Chrome */}
        <section
          className="card-soft-surface rounded-3xl bg-card p-5"
          data-testid="install-android-card"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-income-muted text-income">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">
                {t("installGuide.androidTitle")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {t("installGuide.androidSubtitle")}
              </p>
            </div>
          </div>

          <ol className="mt-4 space-y-3 text-sm text-foreground">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground">
                1
              </span>
              <span>{t("installGuide.androidStep1")}</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground">
                2
              </span>
              <span>{t("installGuide.androidStep2")}</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground">
                3
              </span>
              <span>{t("installGuide.androidStep3")}</span>
            </li>
          </ol>
        </section>

        {/* iPhone / iPad Safari */}
        <section
          className="card-soft-surface rounded-3xl bg-card p-5"
          data-testid="install-ios-card"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
              <Share className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">
                {t("installGuide.iosTitle")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {t("installGuide.iosSubtitle")}
              </p>
            </div>
          </div>

          <ol className="mt-4 space-y-3 text-sm text-foreground">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground">
                1
              </span>
              <span>{t("installGuide.iosStep1")}</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground">
                2
              </span>
              <span className="flex flex-wrap items-center gap-1">
                {t("installGuide.iosStep2")}
                <PlusSquare
                  className="inline h-4 w-4 text-primary"
                  aria-hidden="true"
                />
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground">
                3
              </span>
              <span>{t("installGuide.iosStep3")}</span>
            </li>
          </ol>

          <div className="mt-4 flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning-muted p-3 text-xs text-warning">
            <BellRing className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("installGuide.iosPushNote")}</span>
          </div>
        </section>
      </div>

      {/* Desktop & Offline capability */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card-soft-surface rounded-3xl bg-card p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-muted text-foreground">
              <Laptop className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-bold text-foreground">
              {t("installGuide.desktopTitle")}
            </h2>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {t("installGuide.desktopDesc")}
          </p>
        </section>

        <section className="card-soft-surface rounded-3xl bg-card p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-muted text-foreground">
              <WifiOff className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-bold text-foreground">
              {t("installGuide.offlineTitle")}
            </h2>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {t("installGuide.offlineDesc")}
          </p>
        </section>
      </div>
    </div>
  );

  if (userId) {
    return (
      <AppShell
        userId={userId}
        userEmail={userEmail}
        displayName={displayName}
        timezone={timezone}
        serverPalette={serverPalette}
      >
        {content}
      </AppShell>
    );
  }

  return (
    <main className="min-h-dvh bg-background px-4 py-6 sm:px-6 lg:px-8">{content}</main>
  );
}
