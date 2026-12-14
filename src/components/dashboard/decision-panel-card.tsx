"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, Lightbulb } from "lucide-react";
import type { DecisionInsightItem } from "@/lib/decisions/forecast";
import type { UnusualAlertRecord } from "@/lib/decisions/types";
import { useI18n } from "@/components/providers/i18n-provider";
import { ChartViewportGate } from "@/components/charts/chart-viewport-gate";
import {
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";
import { cn } from "@/lib/utils";

function tonePillClass(tone: DecisionInsightItem["tone"]): string {
  if (tone === "danger") return "bg-expense-muted text-budget-over border-border";
  if (tone === "warn") return "bg-warning-muted text-budget-warn border-border";
  if (tone === "positive") return "bg-income-muted text-budget-safe border-border";
  return "bg-accent/60 text-accent-foreground border-border";
}

export function DecisionPanelCard({
  loading,
  error,
  insights,
  unusualAlerts = [],
  onMarkAlertNormal,
  onRetry,
}: {
  loading: boolean;
  error: boolean;
  insights: DecisionInsightItem[];
  unusualAlerts?: UnusualAlertRecord[];
  onMarkAlertNormal?: (alertId: string) => void | Promise<void>;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const [resolvingId, setResolvingId] = React.useState<string | null>(null);

  const handleNormalClick = async (alertId: string) => {
    if (!onMarkAlertNormal) return;
    setResolvingId(alertId);
    try {
      await onMarkAlertNormal(alertId);
    } finally {
      setResolvingId(null);
    }
  };

  const hasContent = insights.length > 0 || unusualAlerts.length > 0;

  return (
    <WidgetCard
      title={t("dashboard.decisionPanelTitle")}
      subtitle={t("dashboard.decisionPanelSubtitle")}
    >
      <ChartViewportGate minHeight={160} deferUntilActive>
        {loading ? (
          <WidgetSkeleton rows={3} />
        ) : error ? (
          <WidgetError
            message={t("dashboard.loadErrorBody")}
            retryLabel={t("common.retry")}
            onRetry={onRetry}
          />
        ) : !hasContent ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-6 text-center">
            <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <Lightbulb className="size-5" aria-hidden="true" />
            </span>
            <p className="mt-2.5 max-w-xs text-xs text-muted-foreground">
              {t("dashboard.decisionPanelEmpty")}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {unusualAlerts.length > 0 && (
              <div
                data-testid="unusual-alerts-card"
                className="space-y-2 rounded-2xl border border-border bg-warning-muted/60 p-3"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-budget-warn">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                  <span>{t("alerts.cardTitle")}</span>
                </div>
                <ul className="space-y-2">
                  {unusualAlerts.map((alert) => {
                    const message = alert.reason_key
                      ? t(alert.reason_key, alert.reason_params ?? {})
                      : alert.body;
                    return (
                      <li
                        key={alert.id}
                        data-testid={`unusual-alert-${alert.id}`}
                        className="rounded-xl border border-border bg-card p-3 text-xs"
                      >
                        <p className="font-medium break-words text-foreground">
                          {message}
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <Link
                            href={alert.link || "/history?type=expense"}
                            prefetch={false}
                            className="inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-primary hover:underline"
                          >
                            <span>{t("alerts.viewEntriesLink")}</span>
                            <ArrowRight className="size-3.5" aria-hidden="true" />
                          </Link>
                          {onMarkAlertNormal && (
                            <button
                              type="button"
                              disabled={resolvingId === alert.id}
                              onClick={() => void handleNormalClick(alert.id)}
                              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                            >
                              <CheckCircle2
                                className="size-3.5 text-primary"
                                aria-hidden="true"
                              />
                              <span>{t("alerts.thisIsNormalButton")}</span>
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {insights.length > 0 && (
              <ul data-testid="decision-panel-list" className="space-y-2.5">
                {insights.map((insight) => (
                  <li key={insight.id}>
                    <Link
                      href={insight.href}
                      prefetch={false}
                      className={cn(
                        "flex min-h-11 items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-xs font-medium transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        tonePillClass(insight.tone)
                      )}
                    >
                      <span className="min-w-0 flex-1 break-words text-foreground">
                        {insight.title}
                      </span>
                      <ArrowRight
                        className="size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </ChartViewportGate>
    </WidgetCard>
  );
}
