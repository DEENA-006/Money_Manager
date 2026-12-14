"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Plus,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import {
  formatDateInTimezone,
  getLocalDateKeyInTimezone,
} from "@/lib/datetime/timezone";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { CategoryIcon } from "@/lib/categories/icons";
import { formatCurrency } from "@/lib/format/currency";
import {
  filterTransactionsByMember,
  shiftMonthKey,
  type MemberFilterValue,
} from "@/lib/dashboard/aggregations";
import {
  buildCalendarHeatmapMonth,
  invalidateReportCache,
} from "@/lib/reports/reports";
import type {
  LocalCategory,
  LocalDailyLog,
  LocalSettings,
  LocalShortcut,
  LocalTransaction,
} from "@/lib/offline/db";
import { toggleNoSpendingDayOfflineFirst } from "@/lib/offline/sync";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import { WidgetCard } from "@/components/dashboard/shared-card-chrome";
import { MemberFilterBar } from "@/components/household/member-filter-bar";
import { FloatingAddButton } from "@/components/transactions/floating-add-button";
import { LazyQuickAddSheet } from "@/components/transactions/lazy-overlays";
import { getElementRectSnapshot, type OriginRectSnapshot } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface CalendarClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  hasHousehold: boolean;
  initialSettings: LocalSettings | null;
  initialTransactions?: LocalTransaction[];
  initialCategories?: LocalCategory[];
  initialShortcuts?: LocalShortcut[];
  initialDailyLogs?: LocalDailyLog[];
  initialTodayDate?: string;
}

const HEAT_CELL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-background hover:bg-muted/60",
  1: "bg-primary/10 hover:bg-primary/20 border-primary/25",
  2: "bg-primary/25 hover:bg-primary/35 border-primary/40",
  3: "bg-primary/45 hover:bg-primary/55 border-primary/60",
  4: "bg-primary/70 text-primary-foreground border-primary",
};

export function CalendarClient({
  userId,
  userEmail,
  displayName = null,
  hasHousehold,
  initialSettings,
  initialTransactions = [],
  initialCategories = [],
  initialShortcuts = [],
  initialDailyLogs = [],
  initialTodayDate,
}: CalendarClientProps) {
  const { locale, t } = useI18n();
  const bcp47 = LOCALE_LABELS[locale].bcp47;

  const workspace = useWorkspaceData(userId, initialSettings);
  const effectiveSettings = workspace.settings ?? initialSettings;
  const timezone = effectiveSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = effectiveSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = effectiveSettings?.number_format ?? "auto";
  const weekStartsOnMonday = effectiveSettings?.week_start_day !== "sunday";

  const todayDate = React.useMemo(
    () => initialTodayDate ?? getLocalDateKeyInTimezone(new Date(), timezone),
    [initialTodayDate, timezone]
  );

  const [monthKey, setMonthKey] = React.useState(todayDate.slice(0, 7));
  const [selectedDate, setSelectedDate] = React.useState(todayDate);
  const [memberFilter, setMemberFilter] = React.useState<MemberFilterValue>("all");
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [sheetOriginRect, setSheetOriginRect] =
    React.useState<OriginRectSnapshot | null>(null);
  const sheetTriggerRef = React.useRef<HTMLElement | null>(null);
  const openQuickAddSheet = React.useCallback((triggerEl?: HTMLElement | null) => {
    sheetTriggerRef.current = triggerEl ?? null;
    setSheetOriginRect(getElementRectSnapshot(triggerEl ?? null));
    setSheetOpen(true);
  }, []);
  const [togglingNoSpend, setTogglingNoSpend] = React.useState(false);

  const transactions =
    workspace.transactions.length > 0 || !workspace.loading
      ? workspace.transactions
      : initialTransactions;
  const categories =
    workspace.categories.length > 0 || !workspace.loading
      ? workspace.categories
      : initialCategories;
  const shortcuts =
    workspace.shortcuts.length > 0 || !workspace.loading
      ? workspace.shortcuts
      : initialShortcuts;
  const dailyLogs =
    workspace.dailyLogs.length > 0 || !workspace.loading
      ? workspace.dailyLogs
      : initialDailyLogs;

  const [yearNum, monthNum] = monthKey.split("-").map(Number);

  const heatmap = React.useMemo(
    () =>
      buildCalendarHeatmapMonth({
        year: yearNum,
        month: monthNum,
        todayDate,
        transactions,
        dailyLogs,
        viewerUserId: userId,
        memberFilter,
        currency,
        weekStartsOnMonday,
      }),
    [
      yearNum,
      monthNum,
      todayDate,
      transactions,
      dailyLogs,
      userId,
      memberFilter,
      currency,
      weekStartsOnMonday,
    ]
  );

  const monthHeading = React.useMemo(
    () =>
      formatDateInTimezone(`${monthKey}-15T12:00:00Z`, timezone, bcp47, {
        month: "long",
        year: "numeric",
      }),
    [monthKey, timezone, bcp47]
  );

  const weekdayHeaders = React.useMemo(() => {
    const startOffset = weekStartsOnMonday ? 5 : 4; // 2026-01-05 Mon, 2026-01-04 Sun
    return Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(Date.UTC(2026, 0, startOffset + i, 12, 0, 0));
      return new Intl.DateTimeFormat(bcp47, {
        weekday: "short",
        timeZone: "UTC",
      }).format(dt);
    });
  }, [bcp47, weekStartsOnMonday]);

  const categoryMap = React.useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const selectedDayInfo = React.useMemo(
    () => heatmap.days.find((d) => d.date === selectedDate) ?? null,
    [heatmap.days, selectedDate]
  );

  const selectedDayTransactions = React.useMemo(() => {
    const scoped = filterTransactionsByMember(transactions, {
      viewerUserId: userId,
      memberFilter,
    });
    return scoped.filter((tx) => tx.tx_date === selectedDate);
  }, [transactions, userId, memberFilter, selectedDate]);

  const isSelectedNoSpending = dailyLogs.some(
    (l) => l.log_date === selectedDate && l.status === "no_spending"
  );

  const handleToggleNoSpend = async () => {
    if (togglingNoSpend) return;
    setTogglingNoSpend(true);
    try {
      const enable = !isSelectedNoSpending;
      await toggleNoSpendingDayOfflineFirst(userId, selectedDate, enable);
      workspace.setDailyLogs((prev) => {
        if (enable) {
          return [
            ...prev.filter((d) => d.log_date !== selectedDate),
            {
              id: `${userId}:${selectedDate}`,
              user_id: userId,
              log_date: selectedDate,
              status: "no_spending",
              updated_at: new Date().toISOString(),
            },
          ];
        }
        return prev.filter((d) => d.log_date !== selectedDate);
      });
    } finally {
      setTogglingNoSpend(false);
    }
  };

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={timezone}
      serverPalette={effectiveSettings?.palette ?? null}
      wideLayout
    >
      <div className="w-full min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {t("calendar.title")}
            </h1>
            <p className="mt-0.5 break-words text-sm text-muted-foreground">
              {t("calendar.subtitle")}
            </p>
          </div>
          <Link
            href="/reports"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <span>{t("nav.reports")}</span>
          </Link>
        </div>

        {/* Streak & Monthly Totals Strip */}
        <section
          aria-label={t("calendar.summaryLabel")}
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        >
          <div className="card-soft-surface min-w-0 rounded-[18px] bg-card p-4">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Flame className="size-3.5 text-primary" aria-hidden="true" />
              <span>{t("calendar.currentStreakLabel")}</span>
            </p>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {heatmap.streak.streakDays} {t("calendar.daysUnit")}
            </p>
          </div>

          <div className="card-soft-surface min-w-0 rounded-[18px] bg-card p-4">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <AlertCircle className="size-3.5 text-primary" aria-hidden="true" />
              <span>{t("calendar.missedDaysLabel")}</span>
            </p>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {heatmap.streak.missedDates.length}
            </p>
          </div>

          <div className="card-soft-surface min-w-0 rounded-[18px] bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {t("calendar.monthSpendLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-expense tabular-nums">
              {formatCurrency(heatmap.totalMonthSpendDecimal, {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>
        </section>

        {hasHousehold && workspace.householdMembers.length > 1 && (
          <MemberFilterBar
            members={workspace.householdMembers}
            currentUserId={userId}
            value={memberFilter}
            onChange={setMemberFilter}
          />
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Calendar Heatmap Grid */}
          <div className="w-full min-w-0 lg:col-span-7">
            <WidgetCard
              title={monthHeading}
              headerRight={
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={t("calendar.prevMonth")}
                    onClick={() => setMonthKey((k) => shiftMonthKey(k, -1))}
                    className="flex size-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-background hover:bg-muted"
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMonthKey(todayDate.slice(0, 7));
                      setSelectedDate(todayDate);
                    }}
                    className="min-h-10 cursor-pointer rounded-xl border border-border bg-background px-2.5 text-xs font-semibold hover:bg-muted"
                  >
                    {t("nav.today")}
                  </button>
                  <button
                    type="button"
                    aria-label={t("calendar.nextMonth")}
                    onClick={() => setMonthKey((k) => shiftMonthKey(k, 1))}
                    className="flex size-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-background hover:bg-muted"
                  >
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </div>
              }
            >
              {/* Weekday Headers */}
              <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted-foreground">
                {weekdayHeaders.map((wd) => (
                  <div key={wd} className="truncate py-1">
                    {wd}
                  </div>
                ))}
              </div>

              {/* Calendar Day Cells (non-overlapping 7-col grid, readable at 360px) */}
              <div
                data-testid="calendar-heatmap-grid"
                className="grid grid-cols-7 gap-1 sm:gap-1.5"
              >
                {heatmap.days.map((day) => {
                  const isSelected = day.date === selectedDate;
                  const heatClass = day.inCurrentMonth
                    ? HEAT_CELL_CLASSES[day.heatLevel]
                    : "bg-muted/20 opacity-45";

                  return (
                    <button
                      key={day.date}
                      type="button"
                      disabled={day.isFuture || !day.inCurrentMonth}
                      onClick={() => setSelectedDate(day.date)}
                      data-testid={`calendar-day-${day.date}`}
                      aria-label={`${day.date}, ${
                        day.status === "no_spending"
                          ? t("today.noSpendingMarked")
                          : `${formatCurrency(day.totalOutDecimal, {
                              currency,
                              numberFormat,
                              locale,
                            })}`
                      }`}
                      className={cn(
                        "flex min-h-14 cursor-pointer flex-col items-start justify-between rounded-xl border p-1 text-left transition-colors sm:min-h-20 sm:p-1.5 disabled:cursor-default disabled:opacity-40",
                        heatClass,
                        isSelected &&
                          "ring-2 ring-primary ring-offset-1 ring-offset-card",
                        day.status === "missed" &&
                          day.inCurrentMonth &&
                          !day.isFuture &&
                          "border-dashed border-amber-500/70"
                      )}
                    >
                      <div className="flex w-full items-center justify-between gap-0.5">
                        <span
                          className={cn(
                            "text-[11px] font-bold tabular-nums",
                            day.isToday && "underline"
                          )}
                        >
                          {day.dayOfMonth}
                        </span>
                        {day.status === "no_spending" && (
                          <CheckCircle2
                            className="size-3 shrink-0 text-income"
                            aria-hidden="true"
                          />
                        )}
                        {day.status === "missed" && day.inCurrentMonth && (
                          <span
                            aria-hidden="true"
                            className="size-1.5 rounded-full bg-amber-500"
                          />
                        )}
                      </div>

                      {day.inCurrentMonth && (
                        <div className="w-full overflow-hidden">
                          {Number(day.totalOutDecimal) > 0 ? (
                            <span className="block truncate font-mono text-[10px] font-semibold tabular-nums">
                              {Math.round(Number(day.totalOutDecimal))}
                            </span>
                          ) : day.txCount > 0 ? (
                            <span className="block truncate font-mono text-[10px] font-semibold text-income tabular-nums">
                              +{day.txCount}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Heat intensity + Catch-up legend (accessibility cues beyond color) */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <span>{t("calendar.heatLow")}</span>
                  {([0, 1, 2, 3, 4] as const).map((lvl) => (
                    <span
                      key={lvl}
                      className={cn(
                        "inline-block size-3.5 rounded border",
                        HEAT_CELL_CLASSES[lvl]
                      )}
                    />
                  ))}
                  <span>{t("calendar.heatHigh")}</span>
                </div>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-amber-500" />
                  <span>{t("calendar.missedLegend")}</span>
                </span>
              </div>
            </WidgetCard>
          </div>

          {/* Selected Day Detail & Catch-up Panel */}
          <div className="w-full min-w-0 lg:col-span-5">
            <WidgetCard
              title={`${t("calendar.selectedDayTitle")}: ${selectedDate}`}
              className="min-h-[360px]"
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-background/70 p-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">
                      {t("analytics.expenseLabel")}
                    </p>
                    <p className="font-mono text-base font-bold text-expense tabular-nums">
                      {formatCurrency(selectedDayInfo?.totalOutDecimal ?? "0", {
                        currency,
                        numberFormat,
                        locale,
                      })}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">
                      {t("analytics.incomeLabel")}
                    </p>
                    <p className="font-mono text-base font-bold text-income tabular-nums">
                      {formatCurrency(selectedDayInfo?.totalInDecimal ?? "0", {
                        currency,
                        numberFormat,
                        locale,
                      })}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSheetOpen(true)}
                    data-testid="calendar-add-for-day"
                    className="btn-brand-primary inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    <span>{t("calendar.addForSelectedDay")}</span>
                  </button>

                  {selectedDayTransactions.length === 0 && (
                    <button
                      type="button"
                      disabled={togglingNoSpend}
                      onClick={handleToggleNoSpend}
                      data-testid="calendar-no-spend-toggle"
                      className={cn(
                        "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors",
                        isSelectedNoSpending
                          ? "border-primary bg-accent text-accent-foreground"
                          : "border-border bg-background text-foreground hover:bg-muted"
                      )}
                    >
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                      <span>{t("today.noSpendingButton")}</span>
                    </button>
                  )}
                </div>

                {selectedDayTransactions.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
                    <CalendarDays
                      className="mx-auto size-6 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <p className="mt-2 text-xs text-muted-foreground">
                      {isSelectedNoSpending
                        ? t("today.noSpendingMarked")
                        : t("calendar.noEntriesForDay")}
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {selectedDayTransactions.map((tx) => {
                      const cat = tx.category_id
                        ? categoryMap.get(tx.category_id)
                        : undefined;
                      return (
                        <li
                          key={tx.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/70 px-3 py-2 text-xs"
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
                              tx.type === "income" ? "text-income" : "text-expense"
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
              </div>
            </WidgetCard>
          </div>
        </div>
      </div>

      <FloatingAddButton open={sheetOpen} onClick={openQuickAddSheet} />
      <LazyQuickAddSheet
        key={selectedDate}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        originRect={sheetOriginRect}
        triggerRef={sheetTriggerRef}
        userId={userId}
        settings={effectiveSettings}
        categories={categories}
        shortcuts={shortcuts}
        transactions={transactions}
        hasHousehold={hasHousehold}
        initialDate={selectedDate}
        onTransactionSaved={(saved) => {
          workspace.setTransactions((prev) => [
            saved,
            ...prev.filter((r) => r.id !== saved.id),
          ]);
          invalidateReportCache(userId);
        }}
        onTransactionRemoved={(id) => {
          workspace.setTransactions((prev) => prev.filter((r) => r.id !== id));
          invalidateReportCache(userId);
        }}
        onShortcutCreated={(sc) => workspace.setShortcuts((prev) => [...prev, sc])}
        onShortcutDeleted={(id) =>
          workspace.setShortcuts((prev) => prev.filter((s) => s.id !== id))
        }
      />
    </AppShell>
  );
}
