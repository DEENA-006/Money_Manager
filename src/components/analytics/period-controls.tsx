"use client";

import * as React from "react";
import { Calendar, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import type { AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import {
  getPeriodBounds,
  shiftPeriodAnchor,
  type PeriodMode,
  type WeekStartDay,
} from "@/lib/dashboard/aggregations";
import { useI18n } from "@/components/providers/i18n-provider";
import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface PeriodControlsProps {
  mode: PeriodMode;
  anchorDate: string;
  todayDate: string;
  weekStartDay: WeekStartDay;
  locale: AppLocale;
  onModeChange: (nextMode: PeriodMode) => void;
  onAnchorChange: (nextAnchor: string) => void;
}

export function formatPeriodDisplayLabel(
  mode: PeriodMode,
  anchorDate: string,
  weekStartDay: WeekStartDay,
  locale: AppLocale
): string {
  const bounds = getPeriodBounds(mode, anchorDate, weekStartDay);
  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";

  if (mode === "day") {
    const [y, m, d] = bounds.startDate.split("-").map(Number);
    return new Intl.DateTimeFormat(bcp47, {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  }

  if (mode === "week") {
    const [sy, sm, sd] = bounds.startDate.split("-").map(Number);
    const [ey, em, ed] = bounds.endDate.split("-").map(Number);
    const fmt = new Intl.DateTimeFormat(bcp47, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    return `${fmt.format(new Date(Date.UTC(sy, sm - 1, sd)))} – ${fmt.format(
      new Date(Date.UTC(ey, em - 1, ed))
    )}`;
  }

  const [y, m] = bounds.monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat(bcp47, {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function PeriodControls({
  mode,
  anchorDate,
  todayDate,
  weekStartDay,
  locale,
  onModeChange,
  onAnchorChange,
}: PeriodControlsProps) {
  const { t } = useI18n();
  const { isOff, isReduced } = useMotion();
  const bounds = getPeriodBounds(mode, anchorDate, weekStartDay);
  const todayBounds = getPeriodBounds(mode, todayDate, weekStartDay);
  const isCurrentPeriod = bounds.startDate === todayBounds.startDate;
  const displayLabel = formatPeriodDisplayLabel(mode, anchorDate, weekStartDay, locale);

  const pickerId = React.useId();
  const pickerRef = React.useRef<HTMLInputElement>(null);

  const openPicker = React.useCallback(() => {
    const el = pickerRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === "function") {
        el.showPicker();
        return;
      }
    } catch {
      // Fallback for browsers where showPicker is unsupported or throws without gesture
    }
    el.focus();
    el.click();
  }, []);

  const pickerAriaLabel =
    mode === "month" ? t("analytics.selectMonth") : t("analytics.selectDate");

  return (
    <section
      aria-label={t("analytics.periodControlsLabel")}
      className="card-soft-surface flex w-full min-w-0 flex-col gap-3 rounded-[18px] bg-card p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4"
    >
      {/* Day | Week | Month segmented buttons with GPU sliding indicator */}
      <div
        role="group"
        aria-label={t("analytics.periodModeGroup")}
        className="relative grid w-full min-w-0 grid-cols-3 rounded-xl border border-border bg-background p-1 sm:inline-grid sm:w-auto sm:min-w-[240px]"
      >
        <span
          aria-hidden="true"
          data-testid="period-sliding-indicator"
          style={{
            width: "calc((100% - 8px) / 3)",
            transform: `translateX(${(["day", "week", "month"] as const).indexOf(mode) * 100}%)`,
            transitionDuration: isOff || isReduced ? "0ms" : undefined,
          }}
          className="pointer-events-none absolute bottom-1 left-1 top-1 z-0 rounded-lg bg-primary shadow-xs transition-transform duration-200 ease-out"
        />
        {(["day", "week", "month"] as const).map((item) => {
          const active = mode === item;
          return (
            <button
              key={item}
              type="button"
              aria-pressed={active}
              onClick={() => onModeChange(item)}
              data-testid={`period-tab-${item}`}
              className={cn(
                "mm-squash-press relative z-10 min-h-11 min-w-0 cursor-pointer truncate rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3.5",
                active
                  ? "text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t(`analytics.modes.${item}`)}
            </button>
          );
        })}
      </div>

      {/* Previous / Date-or-Month Picker / Next + Today reset */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 sm:justify-end">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-initial">
          <button
            type="button"
            onClick={() =>
              onAnchorChange(shiftPeriodAnchor(mode, anchorDate, -1, weekStartDay))
            }
            aria-label={t("analytics.prevPeriod")}
            data-testid="period-prev"
            className="hit-extend mm-squash-press flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>

          <div className="relative min-w-0 flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={openPicker}
              data-testid="period-picker-button"
              aria-label={`${pickerAriaLabel}: ${displayLabel}`}
              className="flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-w-[180px]"
            >
              <Calendar className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate">{displayLabel}</span>
            </button>
            <input
              ref={pickerRef}
              id={pickerId}
              type={mode === "month" ? "month" : "date"}
              aria-label={pickerAriaLabel}
              tabIndex={-1}
              value={mode === "month" ? anchorDate.slice(0, 7) : anchorDate}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                onAnchorChange(mode === "month" ? `${v}-01` : v);
              }}
              className="sr-only pointer-events-none"
              style={{
                position: "absolute",
                width: 1,
                height: 1,
                opacity: 0,
                overflow: "hidden",
                clipPath: "inset(50%)",
                pointerEvents: "none",
              }}
            />
          </div>

          <button
            type="button"
            onClick={() =>
              onAnchorChange(shiftPeriodAnchor(mode, anchorDate, 1, weekStartDay))
            }
            aria-label={t("analytics.nextPeriod")}
            data-testid="period-next"
            className="hit-extend mm-squash-press flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>

        {!isCurrentPeriod && (
          <button
            type="button"
            onClick={() => onAnchorChange(todayDate)}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>{t("analytics.currentPeriod")}</span>
          </button>
        )}
      </div>
    </section>
  );
}
