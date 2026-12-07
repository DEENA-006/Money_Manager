"use client";

import Link from "next/link";
import { ArrowRight, Lightbulb } from "lucide-react";
import type { DecisionInsightItem } from "@/lib/decisions/forecast";
import { useI18n } from "@/components/providers/i18n-provider";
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
  onRetry,
}: {
  loading: boolean;
  error: boolean;
  insights: DecisionInsightItem[];
  onRetry: () => void;
}) {
  const { t } = useI18n();

  return (
    <WidgetCard
      title={t("dashboard.decisionPanelTitle")}
      subtitle={t("dashboard.decisionPanelSubtitle")}
    >
      {loading ? (
        <WidgetSkeleton rows={3} />
      ) : error ? (
        <WidgetError
          message={t("dashboard.loadErrorBody")}
          retryLabel={t("common.retry")}
          onRetry={onRetry}
        />
      ) : insights.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-6 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Lightbulb className="size-5" aria-hidden="true" />
          </span>
          <p className="mt-2.5 max-w-xs text-xs text-muted-foreground">
            {t("dashboard.decisionPanelEmpty")}
          </p>
        </div>
      ) : (
        <ul data-testid="decision-panel-list" className="space-y-2.5">
          {insights.map((insight) => (
            <li key={insight.id}>
              <Link
                href={insight.href}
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
    </WidgetCard>
  );
}
