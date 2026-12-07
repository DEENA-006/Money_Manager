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
  MonthOverMonthChange,
  MonthlyBalancePoint,
  SavingsRateMetric,
} from "@/lib/dashboard/aggregations";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  TrendBadge,
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";

interface TotalBalanceCardProps {
  loading: boolean;
  error: boolean;
  hasAnyTransactions: boolean;
  thisMonthNetDecimal: string;
  momChange: MonthOverMonthChange;
  savingsRate?: SavingsRateMetric;
  series: MonthlyBalancePoint[];
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  onRetry: () => void;
  onAddTransaction: () => void;
  titleOverride?: string;
  comparisonLabelOverride?: string;
}

export function TotalBalanceCard({
  loading,
  error,
  hasAnyTransactions,
  thisMonthNetDecimal,
  momChange,
  savingsRate,
  series,
  currency,
  numberFormat,
  locale,
  onRetry,
  onAddTransaction,
  titleOverride,
  comparisonLabelOverride,
}: TotalBalanceCardProps) {
  const { t } = useI18n();
  const gradientId = React.useId().replace(/:/g, "");

  return (
    <WidgetCard title={titleOverride ?? t("dashboard.totalBalanceTitle")}>
      {loading ? (
        <WidgetSkeleton rows={2} />
      ) : error ? (
        <WidgetError
          message={t("dashboard.loadErrorBody")}
          retryLabel={t("common.retry")}
          onRetry={onRetry}
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums sm:text-[28px]">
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

          {savingsRate?.available && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
              <span>{t("analytics.savingsRateLabel")}:</span>
              <span className="font-mono tabular-nums">{savingsRate.label}</span>
            </div>
          )}

          {!hasAnyTransactions ? (
            <div className="rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-5 text-center">
              <p className="text-xs text-muted-foreground">
                {t("dashboard.balanceEmptyBody")}
              </p>
              <button
                type="button"
                onClick={onAddTransaction}
                className="btn-brand-primary mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-xl px-4 text-xs font-semibold"
              >
                {t("dashboard.addTransactionCta")}
              </button>
            </div>
          ) : (
            <div
              role="img"
              aria-label={t("dashboard.chartSummaryBalance")}
              className="h-[156px] w-full min-w-0"
            >
              <ResponsiveContainer
                width="100%"
                height={156}
                minWidth={0}
                initialDimension={{ width: 320, height: 156 }}
              >
                <AreaChart
                  data={series}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <defs>
                    <linearGradient
                      id={`bal-grad-${gradientId}`}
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
                    dataKey="label"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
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
                      const point = payload[0]?.payload as
                        MonthlyBalancePoint | undefined;
                      if (!point) return null;
                      return (
                        <div className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs shadow-md">
                          <p className="font-semibold text-foreground">{point.label}</p>
                          <p className="font-mono font-semibold text-primary tabular-nums">
                            {formatCurrency(point.netDecimal, {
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
                    fill={`url(#bal-grad-${gradientId})`}
                    dot={{ r: 2.5, fill: "var(--chart-1)", strokeWidth: 0 }}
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
                <caption>{t("dashboard.chartSummaryBalance")}</caption>
                <tbody>
                  {series.map((pt) => (
                    <tr key={pt.monthKey}>
                      <th>{pt.label}</th>
                      <td>
                        {formatCurrency(pt.netDecimal, {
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
          )}
        </div>
      )}
    </WidgetCard>
  );
}
