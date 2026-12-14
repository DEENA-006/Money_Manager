"use client";

import * as React from "react";
import { Target } from "lucide-react";
import type { AppLocale } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { CategoryIcon } from "@/lib/categories/icons";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type { LocalCategory } from "@/lib/offline/db";
import type { StudioReportModel } from "@/lib/reports/reports";
import type { ReportTab } from "@/lib/validation/phase8";
import { useI18n } from "@/components/providers/i18n-provider";
import { WidgetCard, WidgetSkeleton } from "@/components/dashboard/shared-card-chrome";
import { cn } from "@/lib/utils";

export function ReportsDetailGrid({
  tab,
  report,
  categoryMap,
  isLoading,
  currency,
  numberFormat,
  locale,
  showTopExpenses,
  showPivot,
  onAddTransaction,
  onOpenDrilldown,
}: {
  tab: ReportTab;
  report: StudioReportModel;
  categoryMap: Map<string, LocalCategory>;
  isLoading: boolean;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  showTopExpenses: boolean;
  showPivot: boolean;
  onAddTransaction: () => void;
  onOpenDrilldown: (
    title: string,
    filter: { date?: string; monthKey?: string; categoryId?: string | null }
  ) => void;
}) {
  const { t } = useI18n();

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
      {tab === "day" && (
        <div className="mm-cv-auto w-full min-w-0 md:col-span-1 lg:col-span-6">
          <WidgetCard title={t("reports.dayTimelineTitle")} className="min-h-[320px]">
            {isLoading ? (
              <WidgetSkeleton rows={4} />
            ) : report.dayTimeline.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/30 p-6 text-center">
                <p className="text-xs text-muted-foreground">
                  {t("analytics.dayTimelineEmpty")}
                </p>
                <button
                  type="button"
                  onClick={onAddTransaction}
                  className="btn-brand-primary mt-3 min-h-10 cursor-pointer rounded-xl px-4 text-xs font-semibold"
                >
                  {t("dashboard.addTransactionCta")}
                </button>
              </div>
            ) : (
              <ul className="space-y-2">
                {report.dayTimeline.map((tx, idx) => {
                  const cat = tx.category_id
                    ? categoryMap.get(tx.category_id)
                    : undefined;
                  return (
                    <li
                      key={tx.id}
                      style={
                        {
                          "--stagger-index": Math.min(7, idx),
                        } as React.CSSProperties
                      }
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3 py-2 text-xs",
                        idx < 8 && "mm-stagger"
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <CategoryIcon
                          name={cat?.icon ?? "circle-ellipsis"}
                          className="size-4 shrink-0 text-primary"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-foreground">
                            {tx.item?.trim() ||
                              (cat
                                ? resolveCategoryLabel(cat, locale)
                                : t("categories.others"))}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {cat
                              ? resolveCategoryLabel(cat, locale)
                              : t("categories.others")}
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "font-mono font-bold tabular-nums",
                          tx.type === "income"
                            ? "text-income"
                            : tx.type === "expense"
                              ? "text-expense"
                              : "text-primary"
                        )}
                      >
                        {tx.type === "income" ? "+" : "-"}
                        {formatCurrency(String(tx.amount), {
                          currency,
                          numberFormat,
                          locale,
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </WidgetCard>
        </div>
      )}

      {/* Top 5 (Day) / Top 10 (Week/Month) Expenses */}
      {showTopExpenses && (
        <div className="mm-cv-auto w-full min-w-0 md:col-span-1 lg:col-span-6">
          <WidgetCard
            title={
              tab === "day"
                ? t("reports.top5ExpensesTitle")
                : t("reports.top10ExpensesTitle")
            }
            className="min-h-[300px]"
          >
            {report.topExpenses.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                {t("reports.noExpensesInPeriod")}
              </p>
            ) : (
              <ul className="space-y-2">
                {(tab === "day"
                  ? report.topExpenses.slice(0, 5)
                  : report.topExpenses
                ).map((exp, idx) => (
                  <li
                    key={exp.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-[10px] font-bold">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">
                          {exp.item?.trim() || exp.categoryLabel}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {exp.txDate} · {exp.categoryLabel}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-bold text-expense tabular-nums">
                      {formatCurrency(exp.amountDecimal, {
                        currency,
                        numberFormat,
                        locale,
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </WidgetCard>
        </div>
      )}

      {/* Month Tab Goal Progress */}
      {tab === "month" && report.goalSummaries.length > 0 && (
        <div className="mm-cv-auto w-full min-w-0 md:col-span-1 lg:col-span-6">
          <WidgetCard title={t("reports.goalProgressTitle")} className="min-h-[300px]">
            <ul className="space-y-3">
              {report.goalSummaries.slice(0, 5).map((g) => (
                <li key={g.goal.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                      <Target className="size-3.5 text-primary" aria-hidden="true" />
                      <span className="truncate">{g.goal.name}</span>
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {g.progressPct}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${Math.min(100, g.progressPct)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </WidgetCard>
        </div>
      )}

      {/* Pivot Table: Categories (rows) x Months (columns), scrolling horizontally inside its card */}
      {showPivot && (
        <div className="mm-cv-auto w-full min-w-0 md:col-span-2 lg:col-span-12">
          <WidgetCard
            title={t("reports.pivotTableTitle")}
            subtitle={t("reports.pivotTableSubtitle")}
            className="min-h-[280px] overflow-hidden"
          >
            <div
              data-testid="reports-pivot-scroll"
              className="w-full max-w-full overflow-x-auto pb-1"
            >
              <table
                data-testid="reports-pivot-table"
                className="w-full min-w-[540px] border-collapse text-left text-xs"
              >
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold text-muted-foreground">
                    <th className="py-2 pr-3">{t("add.categoryLabel")}</th>
                    {report.pivotMonths.map((mk) => (
                      <th key={mk} className="whitespace-nowrap px-2 py-2 text-right">
                        {mk}
                      </th>
                    ))}
                    <th className="whitespace-nowrap py-2 pl-3 text-right">
                      {t("reports.pivotTotalColumn")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {report.pivotRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={report.pivotMonths.length + 2}
                        className="py-6 text-center text-muted-foreground"
                      >
                        {t("reports.noExpensesInPeriod")}
                      </td>
                    </tr>
                  ) : (
                    <>
                      {report.pivotRows.map((row) => (
                        <tr key={row.categoryId ?? "uncat"}>
                          <td className="whitespace-nowrap py-2 pr-3 font-medium text-foreground">
                            {row.label}
                          </td>
                          {report.pivotMonths.map((mk) => (
                            <td
                              key={mk}
                              className="whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenDrilldown(`${row.label} (${mk})`, {
                                    monthKey: mk,
                                    categoryId: row.categoryId,
                                  })
                                }
                                className="cursor-pointer hover:text-primary hover:underline"
                              >
                                {formatCurrency(row.monthTotalsDecimal[mk] ?? "0", {
                                  currency,
                                  numberFormat,
                                  locale,
                                })}
                              </button>
                            </td>
                          ))}
                          <td className="whitespace-nowrap py-2 pl-3 text-right font-mono font-bold tabular-nums text-foreground">
                            {formatCurrency(row.totalDecimal, {
                              currency,
                              numberFormat,
                              locale,
                            })}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t-2 border-border bg-muted/40 font-bold">
                        <td className="whitespace-nowrap py-2.5 pr-3 text-foreground">
                          {t("reports.pivotTotalColumn")}
                        </td>
                        {report.pivotMonths.map((mk) => (
                          <td
                            key={mk}
                            className="whitespace-nowrap px-2 py-2.5 text-right font-mono tabular-nums text-foreground"
                          >
                            {formatCurrency(
                              report.pivotColumnTotalsDecimal[mk] ?? "0",
                              {
                                currency,
                                numberFormat,
                                locale,
                              }
                            )}
                          </td>
                        ))}
                        <td className="whitespace-nowrap py-2.5 pl-3 text-right font-mono tabular-nums text-primary">
                          {formatCurrency(report.pivotGrandTotalDecimal, {
                            currency,
                            numberFormat,
                            locale,
                          })}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </WidgetCard>
        </div>
      )}
    </div>
  );
}
