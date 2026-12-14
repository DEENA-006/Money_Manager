"use client";

import * as React from "react";
import type { AppLocale } from "@/config/app";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type { CategorySpendSlice } from "@/lib/dashboard/aggregations";
import { CategoryIcon } from "@/lib/categories/icons";
import { useI18n } from "@/components/providers/i18n-provider";
import { useChangedHighlight } from "@/lib/motion";
import { RollingCurrency } from "@/components/motion/rolling-number";
import { ChartViewportGate } from "@/components/charts/chart-viewport-gate";
import {
  FullWidthFooterLink,
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";

interface MonthlySpendCardProps {
  loading: boolean;
  error: boolean;
  totalDecimal: string;
  slices: CategorySpendSlice[];
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  onRetry: () => void;
  onAddTransaction: () => void;
  titleOverride?: string;
}

const MonthlySpendDonutLazy = React.lazy(() =>
  import("@/components/charts/dashboard-recharts").then((mod) => ({
    default: mod.MonthlySpendDonutChart,
  }))
);

const MONTHLY_SPEND_FALLBACK = (
  <div
    aria-hidden="true"
    className="size-40 rounded-full bg-muted/45 motion-safe:animate-pulse"
  />
);

function LazyMonthlySpendDonut(
  props: React.ComponentProps<
    typeof import("@/components/charts/dashboard-recharts").MonthlySpendDonutChart
  >
) {
  return (
    <React.Suspense fallback={MONTHLY_SPEND_FALLBACK}>
      <MonthlySpendDonutLazy {...props} />
    </React.Suspense>
  );
}

export function MonthlySpendCard({
  loading,
  error,
  totalDecimal,
  slices,
  currency,
  numberFormat,
  locale,
  onRetry,
  onAddTransaction,
  titleOverride,
}: MonthlySpendCardProps) {
  const { t } = useI18n();
  const hasSpend = slices.length > 0;
  const highlighted = useChangedHighlight(
    `${totalDecimal}:${slices.length}`,
    !loading && !error
  );

  return (
    <WidgetCard
      title={titleOverride ?? t("dashboard.monthlySpendTitle")}
      highlighted={highlighted}
      className="min-h-[260px]"
    >
      {loading ? (
        <WidgetSkeleton rows={3} />
      ) : error ? (
        <WidgetError
          message={t("dashboard.loadErrorBody")}
          retryLabel={t("common.retry")}
          onRetry={onRetry}
        />
      ) : !hasSpend ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-6 text-center">
          <p className="font-display text-2xl font-bold text-foreground tabular-nums">
            {formatCurrency("0", { currency, numberFormat, locale })}
          </p>
          <p className="mt-2 max-w-xs text-xs text-muted-foreground">
            {t("dashboard.spendEmptyBody")}
          </p>
          <button
            type="button"
            onClick={onAddTransaction}
            className="btn-brand-primary mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-xl px-4 text-xs font-semibold"
          >
            {t("dashboard.addTransactionCta")}
          </button>
          <FullWidthFooterLink href="/reports" label={t("dashboard.viewFullReport")} />
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-between">
          <div>
            <p className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
              <RollingCurrency
                value={totalDecimal}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                ready={!loading && !error}
              />
            </p>

            <div className="mt-3 flex flex-col items-center gap-4 sm:flex-row">
              <div
                role="img"
                aria-label={t("dashboard.chartSummarySpend")}
                className="relative h-40 w-40 shrink-0"
              >
                <ChartViewportGate minHeight={160} deferUntilActive className="size-40">
                  <LazyMonthlySpendDonut
                    slices={slices}
                    currency={currency}
                    numberFormat={numberFormat}
                    locale={locale}
                  />
                </ChartViewportGate>

                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
                  <span className="max-w-[78px] truncate font-mono text-xs font-bold text-foreground tabular-nums">
                    {formatCurrency(totalDecimal, {
                      currency,
                      numberFormat,
                      locale,
                    })}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {t("dashboard.totalLabel")}
                  </span>
                </div>
              </div>

              <ul className="w-full min-w-0 flex-1 space-y-2">
                {slices.slice(0, 6).map((slice) => (
                  <li
                    key={slice.categoryId}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="size-2.5 shrink-0 rounded-full ring-1 ring-border"
                        style={{ backgroundColor: slice.color }}
                        aria-hidden="true"
                      />
                      <CategoryIcon
                        name={slice.icon}
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                      <span className="truncate font-medium text-foreground">
                        {slice.label}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2 font-mono text-xs tabular-nums">
                      <span className="font-semibold text-foreground">
                        {formatCurrency(slice.amountDecimal, {
                          currency,
                          numberFormat,
                          locale,
                        })}
                      </span>
                      <span className="w-8 text-right text-muted-foreground">
                        {slice.percentage}%
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <FullWidthFooterLink href="/reports" label={t("dashboard.viewFullReport")} />
        </div>
      )}
    </WidgetCard>
  );
}
