"use client";

import * as React from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { AppLocale } from "@/config/app";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type {
  CategorySpendSlice,
  ChartPatternKind,
} from "@/lib/dashboard/aggregations";
import { CategoryIcon } from "@/lib/categories/icons";
import { useI18n } from "@/components/providers/i18n-provider";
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

function getPatternFill(
  pattern: ChartPatternKind,
  fallbackColor: string,
  uid: string,
  idx: number
): string {
  if (pattern === "solid") return fallbackColor;
  return `url(#spend-pat-${uid}-${idx})`;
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
  const uid = React.useId().replace(/:/g, "");
  const hasSpend = slices.length > 0;

  return (
    <WidgetCard
      title={titleOverride ?? t("dashboard.monthlySpendTitle")}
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
          <FullWidthFooterLink
            href="/coming-soon?feature=reports"
            label={t("dashboard.viewFullReport")}
          />
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-between">
          <div>
            <p className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
              {formatCurrency(totalDecimal, {
                currency,
                numberFormat,
                locale,
              })}
            </p>

            <div className="mt-3 flex flex-col items-center gap-4 sm:flex-row">
              <div
                role="img"
                aria-label={t("dashboard.chartSummarySpend")}
                className="relative h-40 w-40 shrink-0"
              >
                <ResponsiveContainer
                  width={160}
                  height={160}
                  minWidth={0}
                  initialDimension={{ width: 160, height: 160 }}
                >
                  <PieChart>
                    <defs>
                      {slices.map((slice, idx) => (
                        <pattern
                          key={slice.categoryId}
                          id={`spend-pat-${uid}-${idx}`}
                          width="8"
                          height="8"
                          patternUnits="userSpaceOnUse"
                          patternTransform={
                            slice.pattern === "diagonal"
                              ? "rotate(45)"
                              : slice.pattern === "horizontal"
                                ? "rotate(90)"
                                : undefined
                          }
                        >
                          <rect width="8" height="8" fill={slice.color} />
                          {slice.pattern === "dots" ? (
                            <circle
                              cx="4"
                              cy="4"
                              r="1.4"
                              fill="var(--card)"
                              fillOpacity="0.45"
                            />
                          ) : slice.pattern === "cross" ? (
                            <path
                              d="M0 4h8M4 0v8"
                              stroke="var(--card)"
                              strokeOpacity="0.35"
                              strokeWidth="1.3"
                            />
                          ) : (
                            <line
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="8"
                              stroke="var(--card)"
                              strokeOpacity="0.35"
                              strokeWidth="2"
                            />
                          )}
                        </pattern>
                      ))}
                    </defs>
                    <Pie
                      data={slices}
                      dataKey="valueNumber"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={46}
                      outerRadius={68}
                      paddingAngle={2}
                      stroke="var(--card)"
                      strokeWidth={2}
                    >
                      {slices.map((slice, idx) => (
                        <Cell
                          key={slice.categoryId}
                          fill={getPatternFill(slice.pattern, slice.color, uid, idx)}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const s = payload[0]?.payload as CategorySpendSlice | undefined;
                        if (!s) return null;
                        return (
                          <div className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs shadow-md">
                            <p className="font-semibold text-foreground">{s.label}</p>
                            <p className="font-mono font-semibold text-primary tabular-nums">
                              {formatCurrency(s.amountDecimal, {
                                currency,
                                numberFormat,
                                locale,
                              })}{" "}
                              ({s.percentage}%)
                            </p>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>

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

          <FullWidthFooterLink
            href="/coming-soon?feature=reports"
            label={t("dashboard.viewFullReport")}
          />
        </div>
      )}
    </WidgetCard>
  );
}
