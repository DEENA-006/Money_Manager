"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AppLocale } from "@/config/app";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type {
  CumulativeNetPoint,
  MonthOverMonthChange,
} from "@/lib/dashboard/aggregations";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  FullWidthFooterLink,
  TrendBadge,
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";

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
  const gradientId = React.useId().replace(/:/g, "");

  return (
    <WidgetCard title={titleOverride ?? t("dashboard.profitOverviewTitle")}>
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
                {formatCurrency(thisMonthNetDecimal, {
                  currency,
                  numberFormat,
                  locale,
                })}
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
              <ResponsiveContainer
                width="100%"
                height={164}
                minWidth={0}
                initialDimension={{ width: 320, height: 164 }}
              >
                <AreaChart
                  data={series}
                  margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
                >
                  <defs>
                    <linearGradient
                      id={`prof-grad-${gradientId}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.28} />
                      <stop
                        offset="95%"
                        stopColor="var(--chart-1)"
                        stopOpacity={0.02}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    stroke="var(--border)"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="dayLabel"
                    minTickGap={24}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                    tickFormatter={(v: number) =>
                      new Intl.NumberFormat(undefined, {
                        notation: "compact",
                        maximumFractionDigits: 1,
                      }).format(v)
                    }
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0]?.payload as CumulativeNetPoint | undefined;
                      if (!pt) return null;
                      return (
                        <div className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs shadow-md">
                          <p className="font-semibold text-foreground">{pt.dayLabel}</p>
                          <p className="font-mono font-semibold text-primary tabular-nums">
                            {formatCurrency(pt.cumulativeNetDecimal, {
                              currency,
                              numberFormat,
                              locale,
                            })}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="valueNumber"
                    stroke="var(--chart-1)"
                    strokeWidth={2.4}
                    fill={`url(#prof-grad-${gradientId})`}
                    dot={false}
                    activeDot={{
                      r: 5,
                      fill: "var(--chart-1)",
                      stroke: "var(--card)",
                      strokeWidth: 2,
                    }}
                  />
                </AreaChart>
              </ResponsiveContainer>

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
