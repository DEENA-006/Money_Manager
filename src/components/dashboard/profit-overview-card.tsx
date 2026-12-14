"use client";

import * as React from "react";
import type { AppLocale } from "@/config/app";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type {
  CumulativeNetPoint,
  MonthOverMonthChange,
} from "@/lib/dashboard/aggregations";
import { useI18n } from "@/components/providers/i18n-provider";
import { useChangedHighlight } from "@/lib/motion";
import { RollingCurrency } from "@/components/motion/rolling-number";
import { ChartViewportGate } from "@/components/charts/chart-viewport-gate";
import {
  FullWidthFooterLink,
  TrendBadge,
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";

const ProfitOverviewChartLazy = React.lazy(() =>
  import("@/components/charts/dashboard-recharts").then((mod) => ({
    default: mod.ProfitOverviewChart,
  }))
);

const PROFIT_OVERVIEW_FALLBACK = (
  <div
    aria-hidden="true"
    className="h-[164px] w-full rounded-2xl bg-muted/45 motion-safe:animate-pulse"
  />
);

function LazyProfitOverviewChart(
  props: React.ComponentProps<
    typeof import("@/components/charts/dashboard-recharts").ProfitOverviewChart
  >
) {
  return (
    <React.Suspense fallback={PROFIT_OVERVIEW_FALLBACK}>
      <ProfitOverviewChartLazy {...props} />
    </React.Suspense>
  );
}

interface ProfitOverviewCardProps {
  loading: boolean;
  error: boolean;
  hasMonthActivity: boolean;
  thisMonthNetDecimal: string;
  momChange: MonthOverMonthChange;
  series: CumulativeNetPoint[];
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  onRetry: () => void;
  onAddTransaction: () => void;
  titleOverride?: string;
  comparisonLabelOverride?: string;
}

export function ProfitOverviewCard({
  loading,
  error,
  hasMonthActivity,
  thisMonthNetDecimal,
  momChange,
  series,
  currency,
  numberFormat,
  locale,
  onRetry,
  onAddTransaction,
  titleOverride,
  comparisonLabelOverride,
}: ProfitOverviewCardProps) {
  const { t } = useI18n();
  const highlighted = useChangedHighlight(
    `${thisMonthNetDecimal}:${series.length}`,
    !loading && !error
  );

  return (
    <WidgetCard
      title={titleOverride ?? t("dashboard.profitOverviewTitle")}
      highlighted={highlighted}
    >
      {loading ? (
        <WidgetSkeleton rows={3} />
      ) : error ? (
        <WidgetError
          message={t("dashboard.loadErrorBody")}
          retryLabel={t("common.retry")}
          onRetry={onRetry}
        />
      ) : !hasMonthActivity ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-6 text-center">
          <p className="font-display text-2xl font-bold text-foreground tabular-nums">
            {formatCurrency("0", { currency, numberFormat, locale })}
          </p>
          <p className="mt-2 max-w-xs text-xs text-muted-foreground">
            {t("dashboard.profitEmptyBody")}
          </p>
          <button
            type="button"
            onClick={onAddTransaction}
            className="btn-brand-primary mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-xl px-4 text-xs font-semibold"
          >
            {t("dashboard.addTransactionCta")}
          </button>
          <FullWidthFooterLink
            href="/analytics"
            label={t("dashboard.viewFullAnalytics")}
          />
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
                <RollingCurrency
                  value={thisMonthNetDecimal}
                  currency={currency}
                  numberFormat={numberFormat}
                  locale={locale}
                  ready={!loading && !error}
                />
              </p>
              <div className="flex items-center gap-1.5">
                <TrendBadge
                  change={momChange}
                  screenReaderLabel={t("dashboard.noPrevMonth")}
                />
                <span className="text-[11px] text-muted-foreground">
                  {momChange.direction === "none"
                    ? t("dashboard.noPrevMonth")
                    : (comparisonLabelOverride ?? t("dashboard.vsLastMonth"))}
                </span>
              </div>
            </div>

            <div
              role="img"
              aria-label={t("dashboard.chartSummaryProfit")}
              className="mt-3 h-[164px] w-full min-w-0"
            >
              <ChartViewportGate
                minHeight={164}
                deferUntilActive
                className="h-[164px] w-full min-w-0"
              >
                <LazyProfitOverviewChart
                  series={series}
                  currency={currency}
                  numberFormat={numberFormat}
                  locale={locale}
                />
              </ChartViewportGate>

              <table className="sr-only">
                <caption>{t("dashboard.chartSummaryProfit")}</caption>
                <tbody>
                  {series.map((pt) => (
                    <tr key={pt.date}>
                      <th>{pt.dayLabel}</th>
                      <td>
                        {formatCurrency(pt.cumulativeNetDecimal, {
                          currency,
                          numberFormat,
                          locale,
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <FullWidthFooterLink
            href="/analytics"
            label={t("dashboard.viewFullAnalytics")}
          />
        </div>
      )}
    </WidgetCard>
  );
}
