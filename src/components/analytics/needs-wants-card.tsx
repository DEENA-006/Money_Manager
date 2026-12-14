"use client";

import * as React from "react";
import { CheckCircle2, CircleDashed, Sparkles } from "lucide-react";
import type { AppLocale } from "@/config/app";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type { NeedsWantsSlice, NeedsWantsSplit } from "@/lib/dashboard/aggregations";
import { useI18n } from "@/components/providers/i18n-provider";
import { ChartViewportGate } from "@/components/charts/chart-viewport-gate";
import {
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";

const NeedsWantsDonutLazy = React.lazy(() =>
  import("@/components/charts/dashboard-recharts").then((mod) => ({
    default: mod.NeedsWantsDonutChart,
  }))
);

const NEEDS_WANTS_FALLBACK = (
  <div
    aria-hidden="true"
    className="size-36 rounded-full bg-muted/45 motion-safe:animate-pulse"
  />
);

function LazyNeedsWantsDonut(
  props: React.ComponentProps<
    typeof import("@/components/charts/dashboard-recharts").NeedsWantsDonutChart
  >
) {
  return (
    <React.Suspense fallback={NEEDS_WANTS_FALLBACK}>
      <NeedsWantsDonutLazy {...props} />
    </React.Suspense>
  );
}

interface NeedsWantsCardProps {
  loading: boolean;
  error: boolean;
  split: NeedsWantsSplit;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  onRetry: () => void;
  onAddTransaction: () => void;
  periodLabel?: string;
}

function SliceIcon({
  kind,
  className,
}: {
  kind: NeedsWantsSlice["key"];
  className?: string;
}) {
  if (kind === "need") {
    return <CheckCircle2 className={className} aria-hidden="true" />;
  }
  if (kind === "want") {
    return <Sparkles className={className} aria-hidden="true" />;
  }
  return <CircleDashed className={className} aria-hidden="true" />;
}

export function NeedsWantsCard({
  loading,
  error,
  split,
  currency,
  numberFormat,
  locale,
  onRetry,
  onAddTransaction,
  periodLabel,
}: NeedsWantsCardProps) {
  const { t } = useI18n();
  const hasSpend = split.slices.length > 0;

  return (
    <WidgetCard
      title={t("analytics.needsWantsTitle")}
      subtitle={periodLabel}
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
          <p className="text-xs text-muted-foreground">
            {t("analytics.needsWantsEmptyBody")}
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
        <div className="flex min-w-0 flex-1 flex-col items-center gap-4 sm:flex-row">
          <ChartViewportGate
            minHeight={144}
            deferUntilActive
            className="flex w-full flex-col items-center gap-4 sm:flex-row sm:items-center"
          >
            <div className="flex w-full flex-col items-center gap-4 sm:flex-row sm:items-center">
              <div
                role="img"
                aria-label={t("analytics.needsWantsChartAria")}
                className="relative h-36 w-36 shrink-0"
              >
                <LazyNeedsWantsDonut
                  split={split}
                  currency={currency}
                  numberFormat={numberFormat}
                  locale={locale}
                />

                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
                  <span className="max-w-[70px] truncate font-mono text-[11px] font-bold text-foreground tabular-nums">
                    {formatCurrency(split.totalExpenseDecimal, {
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

              <ul className="w-full min-w-0 flex-1 space-y-2.5">
                {split.slices.map((slice) => (
                  <li
                    key={slice.key}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="size-2.5 shrink-0 rounded-full ring-1 ring-border"
                        style={{ backgroundColor: slice.color }}
                        aria-hidden="true"
                      />
                      <SliceIcon
                        kind={slice.key}
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                      <span className="truncate font-medium text-foreground">
                        {t(`analytics.needWantLabels.${slice.key}`)}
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

              <table className="sr-only">
                <caption>{t("analytics.needsWantsTitle")}</caption>
                <tbody>
                  {split.slices.map((s) => (
                    <tr key={s.key}>
                      <th>{t(`analytics.needWantLabels.${s.key}`)}</th>
                      <td>
                        {formatCurrency(s.amountDecimal, {
                          currency,
                          numberFormat,
                          locale,
                        })}{" "}
                        ({s.percentage}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartViewportGate>
        </div>
      )}
    </WidgetCard>
  );
}
