"use client";

import * as React from "react";
import {
  Activity,
  Bell,
  Clock,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import type { AdminAggregateMetrics } from "@/lib/admin/owner";
import type { LocalSettings } from "@/lib/offline/db";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";

export interface AdminClientProps {
  userId: string;
  userEmail: string | null;
  displayName: string | null;
  initialSettings: LocalSettings | null;
  initialMetrics: AdminAggregateMetrics | null;
}

export function AdminClient({
  userId,
  userEmail,
  displayName,
  initialSettings,
  initialMetrics,
}: AdminClientProps) {
  const { t } = useI18n();
  const [metrics, setMetrics] = React.useState<AdminAggregateMetrics | null>(
    initialMetrics
  );
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    document.title = `${t("admin.pageTitle")} | ${APP_CONFIG.name}`;
  }, [t]);

  const handleRefresh = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/metrics", { cache: "no-store" });
      if (!res.ok) {
        setErrorMsg(t("admin.loadError"));
        return;
      }
      const data = (await res.json()) as { metrics?: AdminAggregateMetrics };
      if (data.metrics) setMetrics(data.metrics);
    } catch {
      setErrorMsg(t("admin.loadError"));
    } finally {
      setLoading(false);
    }
  };

  const rateLabel =
    metrics?.notificationSuccessRate === null ||
    metrics?.notificationSuccessRate === undefined
      ? "-"
      : `${metrics.notificationSuccessRate}%`;

  const cards = [
    {
      key: "totalUsers",
      label: t("admin.totalUsers"),
      value: String(metrics?.totalUsers ?? 0),
      hint: t("admin.totalUsersHint"),
      icon: Users,
    },
    {
      key: "newUsers7d",
      label: t("admin.newUsers7d"),
      value: String(metrics?.newUsers7d ?? 0),
      hint: t("admin.newUsers7dHint"),
      icon: UserPlus,
    },
    {
      key: "newUsers30d",
      label: t("admin.newUsers30d"),
      value: String(metrics?.newUsers30d ?? 0),
      hint: t("admin.newUsers30dHint"),
      icon: UserPlus,
    },
    {
      key: "dailyActiveUsers",
      label: t("admin.dailyActiveUsers"),
      value: String(metrics?.dailyActiveUsers ?? 0),
      hint: t("admin.dailyActiveUsersHint"),
      icon: Activity,
    },
    {
      key: "notificationSuccess",
      label: t("admin.notificationSuccessRate"),
      value: rateLabel,
      hint: t("admin.notificationBreakdown", {
        sent: metrics?.notificationsSent ?? 0,
        failed: metrics?.notificationsFailed ?? 0,
      }),
      icon: Bell,
    },
    {
      key: "pendingDeletions",
      label: t("admin.pendingDeletions"),
      value: String(metrics?.pendingDeletions ?? 0),
      hint: t("admin.pendingDeletionsHint"),
      icon: Clock,
    },
  ];

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={initialSettings?.timezone ?? APP_CONFIG.defaultTimezone}
      serverPalette={initialSettings?.palette ?? null}
      wideLayout
    >
      <div data-testid="admin-page-root" className="w-full min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {t("admin.title")}
            </h1>
            <p className="mt-0.5 break-words text-sm text-muted-foreground">
              {t("admin.subtitle")}
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleRefresh()}
            data-testid="admin-refresh-btn"
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-muted disabled:opacity-60"
          >
            <RefreshCw
              className={`size-4 text-primary ${loading ? "motion-safe:animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{t("common.retry")}</span>
          </button>
        </div>

        <div
          role="note"
          className="flex items-start gap-2.5 rounded-2xl border border-primary/30 bg-accent/60 p-4 text-xs text-accent-foreground"
        >
          <ShieldCheck
            className="mt-0.5 size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <span>{t("admin.privacyGuarantee")}</span>
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-expense">
            {errorMsg}
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <section
                key={card.key}
                data-testid={`admin-card-${card.key}`}
                className="card-soft-surface w-full min-w-0 space-y-2 rounded-[18px] bg-card p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    {card.label}
                  </p>
                  <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                </div>
                <p className="font-display text-3xl font-bold tabular-nums text-foreground">
                  {card.value}
                </p>
                <p className="text-xs text-muted-foreground">{card.hint}</p>
              </section>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
