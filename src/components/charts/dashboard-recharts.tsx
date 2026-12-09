"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AppLocale } from "@/config/app";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type {
  CategorySpendSlice,
  ChartPatternKind,
  CumulativeNetPoint,
  MonthlyBalancePoint,
  NeedsWantsSlice,
  NeedsWantsSplit,
} from "@/lib/dashboard/aggregations";
import { useI18n } from "@/components/providers/i18n-provider";
import { useMotion } from "@/lib/motion";

function getPatternFill(
  pattern: ChartPatternKind,
  fallbackColor: string,
  uid: string,
  idx: number
): string {
  if (pattern === "solid") return fallbackColor;
  return `url(#spend-pat-${uid}-${idx})`;
}

export function TotalBalanceChart({
  series,
  currency,
  numberFormat,
  locale,
}: {
  series: MonthlyBalancePoint[];
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
}) {
  const gradientId = React.useId().replace(/:/g, "");
  const { isFull, durations } = useMotion();

  return (
    <ResponsiveContainer
      width="100%"
      height={156}
      minWidth={0}
      initialDimension={{ width: 320, height: 156 }}
    >
      <AreaChart data={series} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <defs>
          <linearGradient id={`bal-grad-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.28} />
            <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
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
            const point = payload[0]?.payload as MonthlyBalancePoint | undefined;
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
          isAnimationActive={isFull}
          animationDuration={isFull ? durations.base : 0}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function MonthlySpendDonutChart({
  slices,
  currency,
  numberFormat,
  locale,
}: {
  slices: CategorySpendSlice[];
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
}) {
  const uid = React.useId().replace(/:/g, "");
  const { isFull, durations } = useMotion();

  return (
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
                <circle cx="4" cy="4" r="1.4" fill="var(--card)" fillOpacity="0.45" />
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
          isAnimationActive={isFull}
          animationDuration={isFull ? durations.base : 0}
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
  );
}

export function ProfitOverviewChart({
  series,
  currency,
  numberFormat,
  locale,
}: {
  series: CumulativeNetPoint[];
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
}) {
  const gradientId = React.useId().replace(/:/g, "");
  const { isFull, durations } = useMotion();

  return (
    <ResponsiveContainer
      width="100%"
      height={164}
      minWidth={0}
      initialDimension={{ width: 320, height: 164 }}
    >
      <AreaChart data={series} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
        <defs>
          <linearGradient id={`prof-grad-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.28} />
            <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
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
          isAnimationActive={isFull}
          animationDuration={isFull ? durations.base : 0}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function NeedsWantsDonutChart({
  split,
  currency,
  numberFormat,
  locale,
}: {
  split: NeedsWantsSplit;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
}) {
  const { t } = useI18n();
  const uid = React.useId().replace(/:/g, "");
  const { isFull, durations } = useMotion();

  return (
    <ResponsiveContainer
      width={144}
      height={144}
      minWidth={0}
      initialDimension={{ width: 144, height: 144 }}
    >
      <PieChart>
        <defs>
          {split.slices.map((slice, idx) => (
            <pattern
              key={slice.key}
              id={`nw-pat-${uid}-${idx}`}
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform={slice.pattern === "diagonal" ? "rotate(45)" : undefined}
            >
              <rect width="8" height="8" fill={slice.color} />
              {slice.pattern === "dots" ? (
                <circle cx="4" cy="4" r="1.5" fill="var(--card)" fillOpacity="0.5" />
              ) : slice.pattern === "diagonal" ? (
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="8"
                  stroke="var(--card)"
                  strokeOpacity="0.38"
                  strokeWidth="2.2"
                />
              ) : null}
            </pattern>
          ))}
        </defs>
        <Pie
          data={split.slices}
          dataKey="valueNumber"
          nameKey="key"
          cx="50%"
          cy="50%"
          innerRadius={40}
          outerRadius={60}
          paddingAngle={2}
          stroke="var(--card)"
          strokeWidth={2}
          isAnimationActive={isFull}
          animationDuration={isFull ? durations.base : 0}
        >
          {split.slices.map((slice, idx) => (
            <Cell
              key={slice.key}
              fill={
                slice.pattern === "solid" ? slice.color : `url(#nw-pat-${uid}-${idx})`
              }
            />
          ))}
        </Pie>
        <Tooltip
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const s = payload[0]?.payload as NeedsWantsSlice | undefined;
            if (!s) return null;
            return (
              <div className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs shadow-md">
                <p className="font-semibold text-foreground">
                  {t(`analytics.needWantLabels.${s.key}`)}
                </p>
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
  );
}
