"use client";

import * as React from "react";
import Link from "next/link";
import { Settings, ShieldCheck } from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import type { LocalSettings } from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import { WidgetError, WidgetSkeleton } from "@/components/dashboard/shared-card-chrome";
import { SecuritySection } from "@/components/security/security-section";

export interface SecurityClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  initialSettings: LocalSettings | null;
  canResetPinViaReauth?: boolean;
}

export function SecurityClient({
  userId,
  userEmail,
  displayName = null,
  initialSettings,
  canResetPinViaReauth = false,
}: SecurityClientProps) {
  const { t } = useI18n();
  const workspace = useWorkspaceData(userId, initialSettings);

  const effectiveSettings = workspace.settings ?? initialSettings;
  const timezone = effectiveSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const todayDate = React.useMemo(
    () => getLocalDateKeyInTimezone(new Date(), timezone),
    [timezone]
  );

  React.useEffect(() => {
    document.title = `${t("security.pageTitle")} | ${APP_CONFIG.name}`;
  }, [t]);

  const showInitialSkeleton =
    workspace.loading && !workspace.settings && !initialSettings;

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={timezone}
      serverPalette={effectiveSettings?.palette ?? null}
      wideLayout
    >
      <div data-testid="security-page-root" className="w-full min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {t("security.title")}
            </h1>
            <p className="mt-0.5 break-words text-sm text-muted-foreground">
              {t("security.subtitle")}
            </p>
            <span className="sr-only">{todayDate}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/privacy"
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              <span>{t("common.privacyPolicy")}</span>
            </Link>
            <Link
              href="/settings"
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <Settings className="size-4 text-primary" aria-hidden="true" />
              <span>{t("nav.settings")}</span>
            </Link>
          </div>
        </div>

        {showInitialSkeleton ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="card-soft-surface rounded-[18px] bg-card p-5 lg:col-span-6">
              <WidgetSkeleton rows={4} />
            </div>
            <div className="card-soft-surface rounded-[18px] bg-card p-5 lg:col-span-6">
              <WidgetSkeleton rows={4} />
            </div>
          </div>
        ) : workspace.error && !effectiveSettings ? (
          <WidgetError
            message={t("common.errorTitle")}
            retryLabel={t("common.retry")}
            onRetry={() => void workspace.reload()}
          />
        ) : (
          <SecuritySection
            userId={userId}
            userEmail={userEmail}
            workspace={workspace}
            canResetPinViaReauth={canResetPinViaReauth}
            variant="page"
          />
        )}
      </div>
    </AppShell>
  );
}
