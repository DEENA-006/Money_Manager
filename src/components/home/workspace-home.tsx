"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Clock,
  Globe,
  ShieldCheck,
  Sparkles,
  Wallet,
  AlertTriangle,
  ArrowRight,
  Info,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import { formatCurrency } from "@/lib/format/currency";
import { detectDeviceTimezone, formatDateInTimezone } from "@/lib/datetime/timezone";
import { AppShell } from "@/components/layout/app-shell";
import { useI18n } from "@/components/providers/i18n-provider";
import { FloatingAddButton } from "@/components/transactions/floating-add-button";
import { LazyQuickAddSheet } from "@/components/transactions/lazy-overlays";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { getElementRectSnapshot, type OriginRectSnapshot } from "@/lib/motion";

interface WorkspaceHomeProps {
  isSupabaseConfigured: boolean;
  userId?: string | null;
  userEmail: string | null;
  hasHousehold?: boolean;
  settings: {
    language: string;
    currency: string;
    number_format: "auto" | "indian" | "standard";
    timezone: string;
  } | null;
  settingsLoadError?: boolean;
}

const emptySubscribe = () => () => {};

export function WorkspaceHome({
  isSupabaseConfigured,
  userId = null,
  userEmail,
  hasHousehold = false,
  settings,
  settingsLoadError = false,
}: WorkspaceHomeProps) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const workspace = useWorkspaceData(userId, null);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [sheetOriginRect, setSheetOriginRect] =
    React.useState<OriginRectSnapshot | null>(null);
  const sheetTriggerRef = React.useRef<HTMLElement | null>(null);
  const openQuickAddSheet = React.useCallback((triggerEl?: HTMLElement | null) => {
    sheetTriggerRef.current = triggerEl ?? null;
    setSheetOriginRect(getElementRectSnapshot(triggerEl ?? null));
    setSheetOpen(true);
  }, []);

  const isClient = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const deviceTz = settings?.timezone
    ? settings.timezone
    : isClient
      ? detectDeviceTimezone()
      : APP_CONFIG.defaultTimezone;

  const nowDate = React.useMemo(() => (isClient ? new Date() : null), [isClient]);

  const handleSignOut = async () => {
    const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    router.refresh();
  };

  const activeCurrency = settings?.currency ?? APP_CONFIG.defaultCurrency;
  const activeNumberFormat = settings?.number_format ?? "auto";
  const zeroFormatted = formatCurrency("0", {
    currency: activeCurrency,
    numberFormat: activeNumberFormat,
    locale,
  });

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      timezone={deviceTz}
      onSignOut={userEmail ? handleSignOut : undefined}
    >
      <div className="space-y-5 pb-16">
        {!isSupabaseConfigured && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning-muted p-4 text-xs text-warning"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">{t("common.setupNeeded")}</p>
              <p className="opacity-90">{t("common.setupHint")}</p>
            </div>
          </div>
        )}

        {settingsLoadError && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-destructive/40 bg-expense-muted p-4 text-xs text-expense"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">{t("home.settingsErrorTitle")}</p>
              <p className="opacity-90">{t("home.settingsErrorBody")}</p>
            </div>
          </div>
        )}

        {userEmail && !settings && !settingsLoadError && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4 text-xs text-muted-foreground"
          >
            <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold text-foreground">
                {t("home.settingsEmptyTitle")}
              </p>
              <p>{t("home.settingsEmptyBody")}</p>
            </div>
          </div>
        )}

        <section className="balance-gold-card rounded-3xl p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>{t("common.phaseReady")}</span>
              </span>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                {APP_CONFIG.name}
              </h1>
              <p className="max-w-xl text-sm text-muted-foreground">
                {t("app.tagline")}
              </p>
              <p className="pt-1 text-xs font-medium text-foreground">
                {userEmail
                  ? `${t("home.signedInAs")}: ${userEmail}`
                  : t("home.guestPreview")}
              </p>
            </div>

            {!userEmail && (
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                <Link
                  href="/login"
                  className="btn-gold-gradient inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{t("home.goToLogin")}</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/privacy"
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ShieldCheck className="size-4" aria-hidden="true" />
                  <span>{t("home.viewPrivacy")}</span>
                </Link>
              </div>
            )}
          </div>
        </section>

        <section aria-labelledby="workspace-overview-title" className="space-y-3">
          <h2
            id="workspace-overview-title"
            className="text-sm font-semibold uppercase tracking-wider text-muted-foreground"
          >
            {t("home.quickStatsTitle")}
          </h2>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card-gold-surface rounded-2xl bg-card p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Clock className="size-4 text-primary" aria-hidden="true" />
                <span>{t("home.timezoneLabel")}</span>
              </div>
              <p className="mt-2 truncate font-mono text-sm font-semibold">
                {deviceTz}
              </p>
              {nowDate && (
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  {formatDateInTimezone(
                    nowDate,
                    deviceTz,
                    LOCALE_LABELS[locale].bcp47,
                    {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }
                  )}
                </p>
              )}
            </div>

            <div className="card-gold-surface rounded-2xl bg-card p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Wallet className="size-4 text-primary" aria-hidden="true" />
                <span>{t("home.currencyLabel")}</span>
              </div>
              <p className="mt-2 font-mono text-sm font-semibold tabular-nums">
                {activeCurrency} ({zeroFormatted})
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t(`home.numberFormat.${activeNumberFormat}`)}
              </p>
            </div>

            <div className="card-gold-surface rounded-2xl bg-card p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Globe className="size-4 text-primary" aria-hidden="true" />
                <span>{t("home.languageLabel")}</span>
              </div>
              <p className="mt-2 text-sm font-semibold">
                {LOCALE_LABELS[locale].nativeName}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {LOCALE_LABELS[locale].englishName}
              </p>
            </div>
          </div>
        </section>
      </div>

      {userId && (
        <>
          <FloatingAddButton open={sheetOpen} onClick={openQuickAddSheet} />
          <LazyQuickAddSheet
            open={sheetOpen}
            onClose={() => setSheetOpen(false)}
            originRect={sheetOriginRect}
            triggerRef={sheetTriggerRef}
            userId={userId}
            settings={workspace.settings}
            categories={workspace.categories}
            shortcuts={workspace.shortcuts}
            transactions={workspace.transactions}
            hasHousehold={hasHousehold}
            onTransactionSaved={(tx) =>
              workspace.setTransactions((prev) => [tx, ...prev])
            }
            onTransactionRemoved={(id) =>
              workspace.setTransactions((prev) => prev.filter((r) => r.id !== id))
            }
            onShortcutCreated={(sc) => workspace.setShortcuts((prev) => [...prev, sc])}
            onShortcutDeleted={(id) =>
              workspace.setShortcuts((prev) => prev.filter((s) => s.id !== id))
            }
          />
        </>
      )}
    </AppShell>
  );
}
