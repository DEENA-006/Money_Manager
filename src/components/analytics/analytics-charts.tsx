"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AppLocale } from "@/config/app";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type {
  DailyInOutPoint,
  MonthlyBalancePoint,
} from "@/lib/dashboard/aggregations";
import { useI18n } from "@/components/providers/i18n-provider";

interface SharedChartStyleProps {
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  uid: string;
}

export function AnalyticsWeekBarChart({
  dailySeries,
  currency,
  numberFormat,
  locale,
  uid,
}: SharedChartStyleProps & { dailySeries: DailyInOutPoint[] }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer
      width="100%"
      height={256}
      minWidth={0}
      initialDimension={{ width: 320, height: 256 }}
    >
      <BarChart data={dailySeries} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <pattern
            id={`week-exp-pat-${uid}`}
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="8" height="8" fill="var(--chart-5)" />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="8"
              stroke="var(--card)"
              strokeOpacity="0.4"
              strokeWidth="2"
            />
          </pattern>
        </defs>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
        <XAxis
          dataKey="dayLabel"
          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const pt = payload[0]?.payload as DailyInOutPoint | undefined;
            if (!pt) return null;
            return (
              <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-md">
                <p className="font-semibold text-foreground">{pt.dayLabel}</p>
                <p className="font-mono text-income">
                  {t("add.income")}:{" "}
                  {formatCurrency(pt.incomeDecimal, {
                    currency,
                    numberFormat,
                    locale,
                  })}
                </p>
                <p className="font-mono text-expense">
                  {t("add.expense")}:{" "}
                  {formatCurrency(pt.expenseDecimal, {
                    currency,
                    numberFormat,
                    locale,
                  })}
                </p>
              </div>
            );
          }}
        />
        <Legend />
        <Bar
          name={t("add.income")}
          dataKey="incomeNumber"
          fill="var(--chart-1)"
          radius={[6, 6, 0, 0]}
        />
        <Bar
          name={t("add.expense")}
          dataKey="expenseNumber"
          fill={`url(#week-exp-pat-${uid})`}
          radius={[6, 6, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function AnalyticsMonthDailyChart({
  dailySeries,
  currency,
  numberFormat,
  locale,
  uid,
}: SharedChartStyleProps & { dailySeries: DailyInOutPoint[] }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer
      width="100%"
      height={256}
      minWidth={0}
      initialDimension={{ width: 320, height: 256 }}
    >
      <BarChart data={dailySeries} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <pattern
            id={`month-exp-pat-${uid}`}
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="8" height="8" fill="var(--chart-5)" />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="8"
              stroke="var(--card)"
              strokeOpacity="0.4"
              strokeWidth="2"
            />
          </pattern>
        </defs>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
        <XAxis
          dataKey="dayLabel"
          minTickGap={18}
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
            const pt = payload[0]?.payload as DailyInOutPoint | undefined;
            if (!pt) return null;
            return (
              <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-md">
                <p className="font-semibold text-foreground">{pt.dayLabel}</p>
                <p className="font-mono text-income">
                  {t("add.income")}:{" "}
                  {formatCurrency(pt.incomeDecimal, {
                    currency,
                    numberFormat,
                    locale,
                  })}
                </p>
                <p className="font-mono text-expense">
                  {t("add.expense")}:{" "}
                  {formatCurrency(pt.expenseDecimal, {
                    currency,
                    numberFormat,
                    locale,
                  })}
                </p>
              </div>
            );
          }}
        />
        <Legend />
        <Bar
          name={t("add.income")}
          dataKey="incomeNumber"
          fill="var(--chart-1)"
          radius={[4, 4, 0, 0]}
        />
        <Bar
          name={t("add.expense")}
          dataKey="expenseNumber"
          fill={`url(#month-exp-pat-${uid})`}
          radius={[4, 4, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

export interface IncomeVsExpenseBarDatum {
  key?: string;
  label: string;
  valueNumber: number;
  amountDecimal: string;
  fill: string;
}

export function AnalyticsIncomeVsExpenseChart({
  data,
  currency,
  numberFormat,
  locale,
  uid,
}: SharedChartStyleProps & { data: IncomeVsExpenseBarDatum[] }) {
  return (
    <ResponsiveContainer
      width="100%"
      height={256}
      minWidth={0}
      initialDimension={{ width: 320, height: 256 }}
    >
      <BarChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
        <defs>
          <pattern
            id={`analytics-exp-pat-${uid}`}
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="8" height="8" fill="var(--chart-5)" />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="8"
              stroke="var(--card)"
              strokeOpacity="0.4"
              strokeWidth="2"
            />
          </pattern>
        </defs>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const item = payload[0]?.payload as IncomeVsExpenseBarDatum | undefined;
            if (!item) return null;
            return (
              <div className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs shadow-md">
                <p className="font-semibold">{item.label}</p>
                <p className="font-mono font-semibold text-primary">
                  {formatCurrency(item.amountDecimal, {
                    currency,
                    numberFormat,
                    locale,
                  })}
                </p>
              </div>
            );
          }}
        />
        <Bar dataKey="valueNumber" radius={[8, 8, 0, 0]} maxBarSize={72} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function AnalyticsSixMonthTrendChart({
  sixMonthSeries,
  currency,
  numberFormat,
  locale,
  uid,
}: SharedChartStyleProps & { sixMonthSeries: MonthlyBalancePoint[] }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer
      width="100%"
      height={256}
      minWidth={0}
      initialDimension={{ width: 320, height: 256 }}
    >
      <ComposedChart
        data={sixMonthSeries.map((p) => ({
          ...p,
          incomeNum: Number(p.incomeDecimal),
          expenseNum: Number(p.expenseDecimal),
        }))}
        margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
      >
        <defs>
          <pattern
            id={`trend-exp-pat-${uid}`}
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="8" height="8" fill="var(--chart-5)" />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="8"
              stroke="var(--card)"
              strokeOpacity="0.4"
              strokeWidth="2"
            />
          </pattern>
        </defs>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const pt = payload[0]?.payload as MonthlyBalancePoint | undefined;
            if (!pt) return null;
            return (
              <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-md">
                <p className="font-semibold text-foreground">{pt.label}</p>
                <p className="font-mono text-income">
                  {t("add.income")}:{" "}
                  {formatCurrency(pt.incomeDecimal, {
                    currency,
                    numberFormat,
                    locale,
                  })}
                </p>
                <p className="font-mono text-expense">
                  {t("add.expense")}:{" "}
                  {formatCurrency(pt.expenseDecimal, {
                    currency,
                    numberFormat,
                    locale,
                  })}
                </p>
                <p className="font-mono font-semibold text-primary">
                  {t("analytics.balanceLabel")}:{" "}
                  {formatCurrency(pt.netDecimal, {
                    currency,
                    numberFormat,
                    locale,
                  })}
                </p>
              </div>
            );
          }}
        />
        <Legend />
        <Bar
          name={t("add.income")}
          dataKey="incomeNum"
          fill="var(--chart-1)"
          radius={[4, 4, 0, 0]}
        />
        <Bar
          name={t("add.expense")}
          dataKey="expenseNum"
          fill={`url(#trend-exp-pat-${uid})`}
          radius={[4, 4, 0, 0]}
        />
        <Line
          type="monotone"
          name={t("analytics.balanceLabel")}
          dataKey="valueNumber"
          stroke="var(--chart-2)"
          strokeWidth={2.5}
          dot={{ r: 3.5 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
