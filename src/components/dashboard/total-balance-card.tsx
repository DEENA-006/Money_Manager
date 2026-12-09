"use client";

import * as React from "react";
import dynamic from "next/dynamic";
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

const LazyTotalBalanceChart = dynamic(
  () =>
    import("@/components/charts/dashboard-recharts").then(
      (mod) => mod.TotalBalanceChart
    ),
  {
    ssr: false,
    loading: () => (
      <div
        aria-hidden="true"
        className="h-[156px] w-full rounded-2xl bg-muted/45 motion-safe:animate-pulse"
      />
    ),
  }
);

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
              <LazyTotalBalanceChart
                series={series}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
              />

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
