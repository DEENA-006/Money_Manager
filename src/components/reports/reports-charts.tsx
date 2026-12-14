"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AppLocale } from "@/config/app";
import type { NumberFormatMode } from "@/lib/format/currency";
import { formatCurrency } from "@/lib/format/currency";
import type { ReportTab } from "@/lib/validation/phase8";
import type { StudioReportModel } from "@/lib/reports/reports";
import { WidgetCard, WidgetSkeleton } from "@/components/dashboard/shared-card-chrome";
import { NeedsWantsCard } from "@/components/analytics/needs-wants-card";
import { ScrollSnapCarousel } from "@/components/motion/scroll-snap-carousel";
import { ChartViewportGate } from "@/components/charts/chart-viewport-gate";
import { useI18n } from "@/components/providers/i18n-provider";

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
] as const;

export interface ReportsChartsProps {
  tab: ReportTab;
  report: StudioReportModel;
  topCategories: StudioReportModel["categoryBreakdown"];
  isLoading: boolean;
  hasError: boolean;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  visibility: {
    showOverview: boolean;
    showCategoryBreakdown: boolean;
    showBudgetPace: boolean;
    showTrend6m: boolean;
    showWeekday: boolean;
    showNeedsWants: boolean;
  };
  onRetry: () => void;
  onAddTransaction: () => void;
  onOpenDrilldown: (
    title: string,
    opts?: { date?: string; monthKey?: string; categoryId?: string | null }
  ) => void;
}

export function ReportsCharts({
  tab,
  report,
  topCategories,
  isLoading,
  hasError,
  currency,
  numberFormat,
  locale,
  visibility,
  onRetry,
  onAddTransaction,
  onOpenDrilldown,
}: ReportsChartsProps) {
  const { t } = useI18n();
  const uid = React.useId().replace(/:/g, "");
  const [collapsedLegends, setCollapsedLegends] = React.useState<
    Record<string, boolean>
  >({});

  const toggleLegend = (cardId: string) => {
    setCollapsedLegends((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  };

  const slides: { key: string; label: string; node: React.ReactNode }[] = [];

  if (tab !== "day" && visibility.showOverview) {
    slides.push({
      key: "overview",
      label: t("reports.cashflowBarsTitle"),
      node: (
        <WidgetCard
          title={t("reports.cashflowBarsTitle")}
          subtitle={t("reports.tapBarToDrillDown")}
          headerRight={
            <button
              type="button"
              onClick={() => toggleLegend("overview")}
              className="min-h-8 cursor-pointer rounded-lg border border-border bg-background px-2 text-[11px] font-medium text-muted-foreground"
            >
              {collapsedLegends["overview"]
                ? t("reports.showLegend")
                : t("reports.hideLegend")}
            </button>
          }
          className="min-h-[320px]"
        >
          {isLoading ? (
            <WidgetSkeleton rows={4} />
          ) : (
            <ChartViewportGate
              minHeight={256}
              deferUntilActive
              className="h-64 min-h-[256px] w-full min-w-0"
            >
              <ResponsiveContainer
                width="100%"
                height={256}
                minWidth={0}
                initialDimension={{ width: 320, height: 256 }}
              >
                <BarChart
                  data={report.series}
                  margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                >
                  <defs>
                    <pattern
                      id={`rep-exp-${uid}`}
                      width="6"
                      height="6"
                      patternUnits="userSpaceOnUse"
                      patternTransform="rotate(45)"
                    >
                      <rect width="6" height="6" fill="var(--chart-5)" />
                      <line
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="6"
                        stroke="var(--card)"
                        strokeOpacity="0.4"
                        strokeWidth="2"
                      />
                    </pattern>
                  </defs>
                  <CartesianGrid
                    stroke="var(--border)"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0]
                        ?.payload as StudioReportModel["series"][number];
                      if (!pt) return null;
                      return (
                        <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-md">
                          <p className="font-semibold text-foreground">{pt.key}</p>
                          <p className="text-income tabular-nums">
                            {t("analytics.incomeLabel")}:{" "}
                            {formatCurrency(pt.totalInDecimal, {
                              currency,
                              numberFormat,
                              locale,
                            })}
                          </p>
                          <p className="text-expense tabular-nums">
                            {t("analytics.expenseLabel")}:{" "}
                            {formatCurrency(pt.totalOutDecimal, {
                              currency,
                              numberFormat,
                              locale,
                            })}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="incomeNumber"
                    name={t("analytics.incomeLabel")}
                    fill="var(--chart-1)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(barData) => {
                      const k = (barData as { key?: string })?.key;
                      if (k) {
                        onOpenDrilldown(
                          `${t("reports.drilldownTitle")}: ${k}`,
                          k.length === 7 ? { monthKey: k } : { date: k }
                        );
                      }
                    }}
                  />
                  <Bar
                    dataKey="expenseNumber"
                    name={t("analytics.expenseLabel")}
                    fill={`url(#rep-exp-${uid})`}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(barData) => {
                      const k = (barData as { key?: string })?.key;
                      if (k) {
                        onOpenDrilldown(
                          `${t("reports.drilldownTitle")}: ${k}`,
                          k.length === 7 ? { monthKey: k } : { date: k }
                        );
                      }
                    }}
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartViewportGate>
          )}
          {!collapsedLegends["overview"] && (
            <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-[var(--chart-1)]" />
                {t("analytics.incomeLabel")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-[var(--chart-5)]" />
                {t("analytics.expenseLabel")}
              </span>
            </div>
          )}
        </WidgetCard>
      ),
    });
  }

  if (visibility.showCategoryBreakdown) {
    slides.push({
      key: "category",
      label: t("analytics.categoryBreakdownTitle"),
      node: (
        <WidgetCard
          title={t("analytics.categoryBreakdownTitle")}
          subtitle={t("reports.tapSliceToDrillDown")}
          headerRight={
            <button
              type="button"
              onClick={() => toggleLegend("category")}
              className="min-h-8 cursor-pointer rounded-lg border border-border bg-background px-2 text-[11px] font-medium text-muted-foreground"
            >
              {collapsedLegends["category"]
                ? t("reports.showLegend")
                : t("reports.hideLegend")}
            </button>
          }
          className="min-h-[320px]"
        >
          {isLoading ? (
            <WidgetSkeleton rows={4} />
          ) : topCategories.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-border bg-muted/30 p-6 text-xs text-muted-foreground">
              {t("reports.noExpensesInPeriod")}
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <ChartViewportGate
                minHeight={208}
                deferUntilActive={tab === "day"}
                className="h-52 w-full min-w-0 shrink-0 sm:w-52"
              >
                <ResponsiveContainer
                  width="100%"
                  height={208}
                  minWidth={0}
                  initialDimension={{ width: 208, height: 208 }}
                >
                  <PieChart>
                    <Pie
                      data={topCategories}
                      dataKey="valueNumber"
                      nameKey="label"
                      innerRadius={46}
                      outerRadius={78}
                      paddingAngle={2}
                      isAnimationActive={false}
                    >
                      {topCategories.map((entry, idx) => (
                        <Cell
                          key={entry.categoryId}
                          fill={CHART_COLORS[idx % CHART_COLORS.length]}
                          className="cursor-pointer"
                          onClick={() =>
                            onOpenDrilldown(entry.label, {
                              categoryId:
                                entry.categoryId === "uncategorized"
                                  ? null
                                  : entry.categoryId,
                            })
                          }
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val) =>
                        formatCurrency(String(val ?? 0), {
                          currency,
                          numberFormat,
                          locale,
                        })
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
              </ChartViewportGate>

              {!collapsedLegends["category"] && (
                <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
                  {topCategories.map((cat, idx) => (
                    <li key={cat.categoryId}>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenDrilldown(cat.label, {
                            categoryId:
                              cat.categoryId === "uncategorized"
                                ? null
                                : cat.categoryId,
                          })
                        }
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left hover:bg-muted/60"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                            }}
                          />
                          <span className="truncate font-medium text-foreground">
                            {cat.label}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono font-semibold text-foreground tabular-nums">
                          {formatCurrency(cat.amountDecimal, {
                            currency,
                            numberFormat,
                            locale,
                          })}{" "}
                          ({cat.percentage}%)
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </WidgetCard>
      ),
    });
  }

  if (tab === "month" && visibility.showBudgetPace) {
    slides.push({
      key: "budget-pace",
      label: t("reports.cumulativeBudgetTitle"),
      node: (
        <WidgetCard
          title={t("reports.cumulativeBudgetTitle")}
          className="min-h-[320px]"
        >
          {isLoading ? (
            <WidgetSkeleton rows={4} />
          ) : (
            <ChartViewportGate
              minHeight={256}
              deferUntilActive
              className="h-64 min-h-[256px] w-full min-w-0"
            >
              <ResponsiveContainer
                width="100%"
                height={256}
                minWidth={0}
                initialDimension={{ width: 320, height: 256 }}
              >
                <ComposedChart
                  data={report.cumulativeBudgetSeries}
                  margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                >
                  <CartesianGrid
                    stroke="var(--border)"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(val) =>
                      formatCurrency(String(val ?? 0), {
                        currency,
                        numberFormat,
                        locale,
                      })
                    }
                  />
                  {report.cumulativeBudgetSeries[0]?.budgetLineNumber !== null && (
                    <ReferenceLine
                      y={report.cumulativeBudgetSeries[0]?.budgetLineNumber ?? 0}
                      stroke="var(--expense)"
                      strokeDasharray="4 4"
                      label={{
                        value: t("decisions.budgetTitle"),
                        fill: "var(--expense)",
                        fontSize: 10,
                      }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="cumulativeSpendNumber"
                    name={t("reports.cumulativeSpendLabel")}
                    stroke="var(--chart-1)"
                    strokeWidth={2.5}
                    dot={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </ChartViewportGate>
          )}
        </WidgetCard>
      ),
    });
  }

  if (tab === "month" && visibility.showTrend6m) {
    slides.push({
      key: "trend-6m",
      label: t("analytics.sixMonthTrendTitle"),
      node: (
        <WidgetCard title={t("analytics.sixMonthTrendTitle")} className="min-h-[320px]">
          {isLoading ? (
            <WidgetSkeleton rows={4} />
          ) : (
            <ChartViewportGate
              minHeight={256}
              deferUntilActive
              className="h-64 min-h-[256px] w-full min-w-0"
            >
              <ResponsiveContainer
                width="100%"
                height={256}
                minWidth={0}
                initialDimension={{ width: 320, height: 256 }}
              >
                <ComposedChart
                  data={report.sixMonthTrend}
                  margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                >
                  <CartesianGrid
                    stroke="var(--border)"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(val) =>
                      formatCurrency(String(val ?? 0), {
                        currency,
                        numberFormat,
                        locale,
                      })
                    }
                  />
                  <Bar
                    dataKey="incomeNumber"
                    name={t("analytics.incomeLabel")}
                    fill="var(--chart-1)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="expenseNumber"
                    name={t("analytics.expenseLabel")}
                    fill="var(--chart-5)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="valueNumber"
                    name={t("analytics.balanceLabel")}
                    stroke="var(--chart-2)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </ChartViewportGate>
          )}
        </WidgetCard>
      ),
    });
  }

  if (visibility.showWeekday) {
    slides.push({
      key: "weekday",
      label: t("reports.weekdayPatternTitle"),
      node: (
        <WidgetCard title={t("reports.weekdayPatternTitle")} className="min-h-[300px]">
          <ChartViewportGate
            minHeight={224}
            className="h-56 min-h-[224px] w-full min-w-0"
          >
            <ResponsiveContainer
              width="100%"
              height={224}
              minWidth={0}
              initialDimension={{ width: 320, height: 224 }}
            >
              <BarChart
                data={report.weekdayPattern}
                margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
              >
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
                />
                <Tooltip
                  formatter={(val) =>
                    formatCurrency(String(val ?? 0), {
                      currency,
                      numberFormat,
                      locale,
                    })
                  }
                />
                <Bar
                  dataKey="expenseNumber"
                  name={t("analytics.expenseLabel")}
                  fill="var(--chart-3)"
                  radius={[6, 6, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartViewportGate>
        </WidgetCard>
      ),
    });
  }

  if (visibility.showNeedsWants) {
    slides.push({
      key: "needs-wants",
      label: t("analytics.needsWantsTitle"),
      node: (
        <NeedsWantsCard
          loading={isLoading}
          error={hasError}
          split={report.needsWantsSplit}
          currency={currency}
          numberFormat={numberFormat}
          locale={locale}
          onRetry={onRetry}
          onAddTransaction={onAddTransaction}
        />
      ),
    });
  }

  if (slides.length === 0) return null;

  return (
    <ScrollSnapCarousel
      ariaLabel={t("reports.title")}
      trackTestId="reports-charts-carousel"
      desktopBreakpoint="md"
      desktopGridClassName="md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:pb-0 lg:grid-cols-12"
      slideClassName="w-[86%] shrink-0 snap-start md:col-span-1 md:w-auto lg:col-span-6"
      showNavButtons
      itemLabels={slides.map((s) => s.label)}
      items={slides.map((s, idx) => (
        <div
          key={s.key}
          style={{ "--stagger-index": Math.min(7, idx + 1) } as React.CSSProperties}
          className="mm-stagger h-full w-full min-w-0"
        >
          {s.node}
        </div>
      ))}
    />
  );
}
