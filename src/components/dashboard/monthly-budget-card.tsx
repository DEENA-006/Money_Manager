"use client";

import Link from "next/link";
import { AlertTriangle, PiggyBank } from "lucide-react";
import type { AppLocale } from "@/config/app";
import type { BudgetProgressItem } from "@/lib/decisions/budgets";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import { useI18n } from "@/components/providers/i18n-provider";
import { useChangedHighlight } from "@/lib/motion";
import { RollingCurrency, RollingPercent } from "@/components/motion/rolling-number";
import { ChartViewportGate } from "@/components/charts/chart-viewport-gate";
import {
  FullWidthFooterLink,
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";
import {
  budgetSeverityBarClass,
  budgetSeverityTextClass,
} from "@/components/decisions/budget-client";
import { cn } from "@/lib/utils";

export function MonthlyBudgetCard({
  loading,
  error,
  onRetry,
  items = [],
  currency = "INR",
  numberFormat = "auto",
  locale = "en",
}: {
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  items?: BudgetProgressItem[];
  currency?: string;
  numberFormat?: NumberFormatMode;
  locale?: AppLocale;
}) {
  const { t } = useI18n();
  const budgetSig = items
    .slice(0, 4)
    .map((item) => `${item.id}:${item.spentDecimal}:${item.percentage}`)
    .join("|");
  const highlighted = useChangedHighlight(budgetSig, !loading && !error);

  return (
    <WidgetCard title={t("dashboard.monthlyBudgetTitle")} highlighted={highlighted}>
      <ChartViewportGate minHeight={200} deferUntilActive>
        {loading ? (
          <WidgetSkeleton rows={2} />
        ) : error ? (
          <WidgetError
            message={t("dashboard.loadErrorBody")}
            retryLabel={t("common.retry")}
            onRetry={onRetry}
          />
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-6 text-center">
            <span className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <PiggyBank className="size-5" aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-semibold text-foreground">
              {t("dashboard.monthlyBudgetEmptyTitle")}
            </p>
            <p className="mt-1 max-w-xs text-xs text-muted-foreground">
              {t("dashboard.monthlyBudgetEmptyBody")}
            </p>
            <Link
              href="/budget"
              prefetch={false}
              className="btn-brand-primary mt-4 inline-flex min-h-11 items-center rounded-xl px-4 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("dashboard.monthlyBudgetCta")}
            </Link>
          </div>
        ) : (
          <div className="flex flex-1 flex-col justify-between">
            <ul className="space-y-3" data-testid="dashboard-budget-bars">
              {items.slice(0, 4).map((item) => {
                const isOver = item.severity === "over" || item.reached100;
                return (
                  <li
                    key={item.id}
                    data-over-budget={isOver ? "true" : "false"}
                    className={cn(
                      "space-y-1.5",
                      isOver &&
                        "mm-overbudget-pulse rounded-xl border border-destructive/45 bg-expense-muted/35 p-2.5"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
                        <span className="truncate">{item.label}</span>
                        {(item.reached80 || isOver) && (
                          <AlertTriangle
                            className={cn(
                              "size-3.5 shrink-0",
                              budgetSeverityTextClass(item.severity)
                            )}
                            aria-hidden="true"
                          />
                        )}
                        {isOver && (
                          <span className="inline-flex shrink-0 items-center rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold text-destructive-foreground">
                            {t("decisions.overBudgetBadge")}
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 font-mono text-xs font-semibold tabular-nums",
                          budgetSeverityTextClass(item.severity)
                        )}
                      >
                        <RollingPercent
                          value={item.percentage}
                          ready={!loading && !error}
                        />
                      </span>
                    </div>

                    <div
                      role="progressbar"
                      aria-valuenow={Math.round(item.percentage)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={item.label}
                      className="h-2 w-full overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        data-severity={item.severity}
                        className={cn(
                          "h-full rounded-full transition-all",
                          budgetSeverityBarClass(item.severity)
                        )}
                        style={{ width: `${item.clampedBarPct}%` }}
                      />
                    </div>

                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      <RollingCurrency
                        value={item.spentDecimal}
                        currency={currency}
                        numberFormat={numberFormat}
                        locale={locale}
                        ready={!loading && !error}
                      />{" "}
                      {t("decisions.spentOfLimit", {
                        spent: "",
                        limit: formatCurrency(item.limitDecimal, {
                          currency,
                          numberFormat,
                          locale,
                        }),
                      }).trim()}
                    </p>
                  </li>
                );
              })}
            </ul>

            <FullWidthFooterLink
              href="/budget"
              label={t("dashboard.manageBudgetsCta")}
            />
          </div>
        )}
      </ChartViewportGate>
    </WidgetCard>
  );
}
