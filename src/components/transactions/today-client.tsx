"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Flame,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import {
  computePeriodTotals,
  filterTransactionsByMember,
  type MemberFilterValue,
} from "@/lib/dashboard/aggregations";
import {
  buildCatchUpMonthGrid,
  computeStreakAndMissedDays,
} from "@/lib/streak/calendar";
import type {
  LocalCategory,
  LocalDailyLog,
  LocalSettings,
  LocalShortcut,
  LocalTransaction,
} from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import {
  saveTransactionOfflineFirst,
  toggleNoSpendingDayOfflineFirst,
  updateOrDeleteTransactionOfflineFirst,
} from "@/lib/offline/sync";
import { useI18n } from "@/components/providers/i18n-provider";
import { useSync } from "@/components/providers/sync-provider";
import { AppShell } from "@/components/layout/app-shell";
import { MemberFilterBar } from "@/components/household/member-filter-bar";
import { TransactionItemRow } from "@/components/transactions/transaction-item-row";
import { FloatingAddButton } from "@/components/transactions/floating-add-button";
import {
  LazyEditTransactionModal,
  LazyQuickAddSheet,
} from "@/components/transactions/lazy-overlays";
import { RollingCurrency } from "@/components/motion/rolling-number";
import { LazyMilestoneCelebration } from "@/components/motion/lazy-celebration";
import {
  claimNextUncelebratedMilestone,
  evaluateStreakMilestone,
  getElementRectSnapshot,
  runWithViewTransition,
  useChangedHighlight,
  useMotion,
  type MilestoneEvent,
  type OriginRectSnapshot,
} from "@/lib/motion";
import { TodaySkeleton } from "@/components/ui/skeletons";
import { cn } from "@/lib/utils";

export function TodayClient({
  userId,
  userEmail,
  displayName = null,
  initialSettings,
  hasHousehold,
  initialCategories,
  initialShortcuts,
  initialTransactions,
  initialDailyLogs,
  deferInitialSync = false,
}: {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  initialSettings: LocalSettings | null;
  hasHousehold: boolean;
  initialCategories?: LocalCategory[];
  initialShortcuts?: LocalShortcut[];
  initialTransactions?: LocalTransaction[];
  initialDailyLogs?: LocalDailyLog[];
  deferInitialSync?: boolean;
}) {
  const workspace = useWorkspaceData(userId, initialSettings, null, null, {
    categories: initialCategories,
    shortcuts: initialShortcuts,
    transactions: initialTransactions,
    dailyLogs: initialDailyLogs,
    deferSync: deferInitialSync,
  });

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={workspace.settings?.timezone ?? initialSettings?.timezone ?? null}
      serverPalette={workspace.settings?.palette ?? initialSettings?.palette ?? null}
    >
      <TodayBody userId={userId} hasHousehold={hasHousehold} workspace={workspace} />
    </AppShell>
  );
}

function TodayBody({
  userId,
  hasHousehold,
  workspace,
}: {
  userId: string;
  hasHousehold: boolean;
  workspace: ReturnType<typeof useWorkspaceData>;
}) {
  const { locale, t } = useI18n();
  const { refreshSyncState } = useSync();

  const timezone = workspace.settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = workspace.settings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = workspace.settings?.number_format ?? "auto";
  const weekStartDay = workspace.settings?.week_start_day ?? "monday";

  const todayDate = React.useMemo(
    () => getLocalDateKeyInTimezone(new Date(), timezone),
    [timezone]
  );

  const [calYear, setCalYear] = React.useState(() => Number(todayDate.split("-")[0]));
  const [calMonth, setCalMonth] = React.useState(() => Number(todayDate.split("-")[1]));
  const [selectedPastDate, setSelectedPastDate] = React.useState<string | null>(null);
  const { mode: motionMode } = useMotion();
  const [editingTx, setEditingTx] = React.useState<LocalTransaction | null>(null);
  const [activeTransitionTxId, setActiveTransitionTxId] = React.useState<string | null>(
    null
  );
  const [editOriginRect, setEditOriginRect] = React.useState<OriginRectSnapshot | null>(
    null
  );
  const editTriggerRef = React.useRef<HTMLElement | null>(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [sheetMounted, setSheetMounted] = React.useState(false);
  const [sheetOriginRect, setSheetOriginRect] =
    React.useState<OriginRectSnapshot | null>(null);
  const sheetTriggerRef = React.useRef<HTMLElement | null>(null);

  const openQuickAddSheet = React.useCallback((triggerEl?: HTMLElement | null) => {
    sheetTriggerRef.current = triggerEl ?? null;
    setSheetOriginRect(getElementRectSnapshot(triggerEl ?? null));
    setSheetMounted(true);
    setSheetOpen(true);
  }, []);

  const openEditWithTransition = React.useCallback(
    (tx: LocalTransaction, triggerEl?: HTMLElement | null) => {
      editTriggerRef.current = triggerEl ?? null;
      setEditOriginRect(getElementRectSnapshot(triggerEl ?? null));
      setActiveTransitionTxId(tx.id);
      runWithViewTransition(
        motionMode,
        () => {
          setEditingTx(tx);
        },
        () => {
          setActiveTransitionTxId(null);
        }
      );
    },
    [motionMode]
  );
  const [toast, setToast] = React.useState<{
    message: string;
    undoDeleteTx?: LocalTransaction;
  } | null>(null);
  const [memberFilter, setMemberFilter] = React.useState<MemberFilterValue>("all");

  const memberNameById = React.useMemo(
    () =>
      new Map(
        workspace.householdMembers.map((m) => [
          m.user_id,
          m.display_name || m.email?.split("@")[0] || t("household.memberRole"),
        ])
      ),
    [workspace.householdMembers, t]
  );

  const memberFilteredTransactions = React.useMemo(
    () =>
      filterTransactionsByMember(workspace.transactions, {
        viewerUserId: userId,
        memberFilter,
      }),
    [workspace.transactions, userId, memberFilter]
  );

  const categoryMap = React.useMemo(
    () => new Map(workspace.categories.map((c) => [c.id, c])),
    [workspace.categories]
  );

  const todayTransactions = React.useMemo(
    () =>
      memberFilteredTransactions.filter(
        (tx) => !tx.deleted_at && tx.tx_date === todayDate
      ),
    [memberFilteredTransactions, todayDate]
  );

  const todaySqlSummary = React.useMemo(
    () =>
      memberFilter === "all" &&
      workspace.pendingTransactionCount === 0 &&
      workspace.summaries
        ? workspace.summaries.daily.find((d) => d.period_date === todayDate)
        : undefined,
    [memberFilter, workspace.pendingTransactionCount, workspace.summaries, todayDate]
  );

  const { totalIn, totalOut, balance } = React.useMemo(() => {
    if (todaySqlSummary) {
      return {
        totalIn: todaySqlSummary.total_in,
        totalOut: todaySqlSummary.total_out,
        balance: todaySqlSummary.balance,
      };
    }
    if (
      memberFilter === "all" &&
      workspace.pendingTransactionCount === 0 &&
      workspace.summaries &&
      workspace.summaries.daily.length > 0
    ) {
      return {
        totalIn: "0.00",
        totalOut: "0.00",
        balance: "0.00",
      };
    }
    const summary = computePeriodTotals({
      transactions: todayTransactions,
      currency,
      filter: { txDate: todayDate },
    });
    return {
      totalIn: summary.income,
      totalOut: summary.expense,
      balance: summary.net,
    };
  }, [
    todaySqlSummary,
    memberFilter,
    workspace.pendingTransactionCount,
    workspace.summaries,
    todayTransactions,
    currency,
    todayDate,
  ]);

  const changedIn = useChangedHighlight(totalIn, !workspace.loading);
  const changedOut = useChangedHighlight(totalOut, !workspace.loading);
  const changedBalance = useChangedHighlight(balance, !workspace.loading);
  const [celebration, setCelebration] = React.useState<MilestoneEvent | null>(null);

  const txDatesList = React.useMemo(() => {
    const set = new Set(
      workspace.transactions.filter((tx) => !tx.deleted_at).map((tx) => tx.tx_date)
    );
    if (workspace.summaries?.daily) {
      for (const row of workspace.summaries.daily) {
        if (row.count > 0) set.add(row.period_date);
      }
    }
    return [...set];
  }, [workspace.transactions, workspace.summaries]);
  const noSpendDatesList = React.useMemo(
    () => workspace.dailyLogs.map((dl) => dl.log_date),
    [workspace.dailyLogs]
  );

  const streakSummary = React.useMemo(
    () =>
      computeStreakAndMissedDays({
        transactionDates: txDatesList,
        noSpendingDates: noSpendDatesList,
        todayDate,
      }),
    [txDatesList, noSpendDatesList, todayDate]
  );

  React.useEffect(() => {
    if (workspace.loading) return;
    const candidate = evaluateStreakMilestone(streakSummary.streakDays);
    if (!candidate) return;
    const tId = window.setTimeout(() => {
      const claimed = claimNextUncelebratedMilestone(userId, [candidate]);
      if (claimed) setCelebration(claimed);
    }, 0);
    return () => window.clearTimeout(tId);
  }, [workspace.loading, streakSummary.streakDays, userId]);

  const calendarCells = React.useMemo(
    () =>
      buildCatchUpMonthGrid({
        year: calYear,
        month1To12: calMonth,
        weekStartDay,
        todayDate,
        firstLoggedDate: streakSummary.firstLoggedDate,
        transactionDates: new Set(txDatesList),
        noSpendingDates: new Set(noSpendDatesList),
      }),
    [
      calYear,
      calMonth,
      weekStartDay,
      todayDate,
      streakSummary.firstLoggedDate,
      txDatesList,
      noSpendDatesList,
    ]
  );

  const handleToggleNoSpending = async (dateStr: string, enable: boolean) => {
    const prevLogs = workspace.dailyLogs;
    if (enable) {
      workspace.setDailyLogs((prev) => [
        ...prev.filter((d) => d.log_date !== dateStr),
        {
          id: `${userId}:${dateStr}`,
          user_id: userId,
          log_date: dateStr,
          status: "no_spending",
          updated_at: new Date().toISOString(),
        },
      ]);
    } else {
      workspace.setDailyLogs((prev) => prev.filter((d) => d.log_date !== dateStr));
    }
    try {
      await toggleNoSpendingDayOfflineFirst(userId, dateStr, enable);
      await refreshSyncState();
    } catch {
      workspace.setDailyLogs(prevLogs);
    }
  };

  const handleSaveEdit = async (
    tx: LocalTransaction,
    patch: Partial<
      Pick<
        LocalTransaction,
        | "type"
        | "amount"
        | "category_id"
        | "item"
        | "note"
        | "tx_date"
        | "need_want"
        | "is_private"
      >
    >
  ) => {
    const { transaction: updated } = await updateOrDeleteTransactionOfflineFirst(
      userId,
      tx,
      patch
    );
    workspace.setTransactions((prev) =>
      prev.map((row) => (row.id === updated.id ? updated : row))
    );
    await refreshSyncState();
  };

  const handleDeleteTx = async (tx: LocalTransaction) => {
    const prevTxs = workspace.transactions;
    workspace.setTransactions((prev) => prev.filter((row) => row.id !== tx.id));
    setToast({ message: t("today.deletedToast"), undoDeleteTx: tx });
    try {
      await updateOrDeleteTransactionOfflineFirst(userId, tx, {
        deleted_at: new Date().toISOString(),
      });
      await refreshSyncState();
    } catch {
      workspace.setTransactions(prevTxs);
    }
  };

  const handleUndoDelete = async (tx: LocalTransaction) => {
    const { transaction: restored } = await updateOrDeleteTransactionOfflineFirst(
      userId,
      tx,
      {
        deleted_at: null,
      }
    );
    workspace.setTransactions((prev) => [restored, ...prev]);
    await refreshSyncState();
    setToast({ message: t("today.restoredToast") });
  };

  const handleDuplicateTx = async (tx: LocalTransaction) => {
    const res = await saveTransactionOfflineFirst({
      user_id: userId,
      household_id: tx.household_id,
      category_id: tx.category_id,
      type: tx.type,
      amount: String(tx.amount),
      currency: tx.currency,
      timezone,
      item: tx.item,
      note: tx.note,
      tx_date: todayDate,
      need_want: tx.need_want,
      is_private: tx.is_private,
      source: "manual",
      confirm_duplicate: true,
    });
    if (res.ok) {
      workspace.setTransactions((prev) => [res.transaction, ...prev]);
      await refreshSyncState();
      setToast({ message: t("today.duplicatedToast") });
    }
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(calYear, calMonth - 1 + delta, 1));
    setCalYear(d.getUTCFullYear());
    setCalMonth(d.getUTCMonth() + 1);
  };

  if (workspace.loading) {
    return <TodaySkeleton />;
  }

  if (workspace.error) {
    return (
      <div
        role="alert"
        className="rounded-3xl border border-destructive/40 bg-expense-muted p-6 text-center text-expense"
      >
        <p className="text-sm font-semibold">{t("common.errorTitle")}</p>
        <button
          type="button"
          onClick={() => void workspace.reload()}
          className="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          <span>{t("common.retry")}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {t("today.title")}
          </h1>
          <p className="font-mono text-xs text-muted-foreground">{todayDate}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl border border-border bg-card px-3.5 text-xs font-semibold">
            <Flame className="size-4 text-primary" aria-hidden="true" />
            <span>{t("today.streakCount", { count: streakSummary.streakDays })}</span>
          </span>

          <Link
            href="/add"
            prefetch={false}
            className="btn-brand-primary inline-flex min-h-11 items-center gap-1.5 rounded-2xl px-4 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>{t("today.quickAddCta")}</span>
          </Link>
        </div>
      </div>

      {celebration && (
        <LazyMilestoneCelebration
          milestone={celebration}
          onDismiss={() => setCelebration(null)}
        />
      )}

      {toast && (
        <div
          role="status"
          className="mm-overlay-enter flex items-center justify-between gap-2 rounded-2xl border border-primary/30 bg-accent px-4 py-3 text-xs font-medium text-accent-foreground"
        >
          <span className="min-w-0 flex-1">{toast.message}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            {toast.undoDeleteTx && (
              <button
                type="button"
                onClick={() => void handleUndoDelete(toast.undoDeleteTx!)}
                className="min-h-9 cursor-pointer rounded-lg bg-card px-3 text-xs font-semibold text-foreground"
              >
                {t("common.undo")}
              </button>
            )}
            <button
              type="button"
              aria-label={t("common.dismiss")}
              onClick={() => setToast(null)}
              className="hit-extend flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Totals In / Out / Balance */}
      <MemberFilterBar
        members={workspace.householdMembers}
        currentUserId={userId}
        value={memberFilter}
        onChange={setMemberFilter}
      />

      <div className="grid grid-cols-3 gap-2.5">
        <div
          data-changed={changedIn ? "true" : "false"}
          className="card-gold-surface mm-change-glow rounded-2xl bg-card p-3.5"
        >
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <ArrowUpRight className="size-3.5 text-income" aria-hidden="true" />
            <span>{t("today.inLabel")}</span>
          </p>
          <p className="font-display mt-1 truncate text-base font-bold text-income sm:text-lg">
            <RollingCurrency
              value={totalIn}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              ready={!workspace.loading}
            />
          </p>
        </div>
        <div
          data-changed={changedOut ? "true" : "false"}
          className="card-gold-surface mm-change-glow rounded-2xl bg-card p-3.5"
        >
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <ArrowDownRight className="size-3.5 text-expense" aria-hidden="true" />
            <span>{t("today.outLabel")}</span>
          </p>
          <p className="font-display mt-1 truncate text-base font-bold text-expense sm:text-lg">
            <RollingCurrency
              value={totalOut}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              ready={!workspace.loading}
            />
          </p>
        </div>
        <div
          data-changed={changedBalance ? "true" : "false"}
          className="balance-gold-card mm-change-glow rounded-2xl p-3.5"
        >
          <p className="text-xs text-muted-foreground">{t("today.balanceLabel")}</p>
          <p className="font-display mt-1 truncate text-base font-bold text-foreground sm:text-lg">
            <RollingCurrency
              value={balance}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              ready={!workspace.loading}
            />
          </p>
        </div>
      </div>

      {/* No Spending Today button */}
      <div>
        <button
          type="button"
          onClick={() =>
            void handleToggleNoSpending(todayDate, !streakSummary.todayNoSpending)
          }
          className={cn(
            "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl border px-4 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            streakSummary.todayNoSpending
              ? "border-primary bg-accent text-accent-foreground"
              : "border-border bg-card text-foreground hover:bg-muted"
          )}
        >
          <CalendarCheck className="size-4 text-primary" aria-hidden="true" />
          <span>
            {streakSummary.todayNoSpending
              ? t("today.noSpendingMarked")
              : t("today.noSpendingButton")}
          </span>
        </button>
      </div>

      {/* Today's Entries */}
      {todayTransactions.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/70 p-6 text-center">
          <p className="text-sm font-semibold">{t("today.emptyTitle")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("today.emptyBody")}</p>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-3xl border border-border bg-card">
          {todayTransactions.map((tx, idx) => (
            <TransactionItemRow
              key={tx.id}
              transaction={tx}
              category={tx.category_id ? categoryMap.get(tx.category_id) : undefined}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              staggerIndex={idx < 8 ? idx : undefined}
              currentUserId={userId}
              authorLabel={
                tx.user_id !== userId ? (memberNameById.get(tx.user_id) ?? null) : null
              }
              onEdit={openEditWithTransition}
              sharedTransitionActive={activeTransitionTxId === tx.id}
              onDuplicate={(row) => void handleDuplicateTx(row)}
              onDelete={(row) => void handleDeleteTx(row)}
            />
          ))}
        </ul>
      )}

      {/* Missed-Day Catch-Up Calendar */}
      <section
        id="catch-up"
        className="space-y-3 rounded-3xl border border-border bg-card p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">{t("today.catchUpTitle")}</h2>
            <p className="text-xs text-muted-foreground">
              {streakSummary.firstLoggedDate
                ? streakSummary.missedDates.length > 0
                  ? t("today.missedDaysSummary", {
                      count: streakSummary.missedDates.length,
                      start: streakSummary.firstLoggedDate,
                    })
                  : t("today.allCaughtUp")
                : t("today.catchUpSubtitle")}
            </p>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={t("today.prevMonth")}
              onClick={() => shiftMonth(-1)}
              className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border hover:bg-muted"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <span className="min-w-24 text-center font-mono text-xs font-semibold">
              {calYear}-{String(calMonth).padStart(2, "0")}
            </span>
            <button
              type="button"
              aria-label={t("today.nextMonth")}
              onClick={() => shiftMonth(1)}
              className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border hover:bg-muted"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-primary" />
            {t("today.legendLogged")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-secondary" />
            {t("today.legendNoSpend")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-warning bg-warning-muted" />
            {t("today.legendMissed")}
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {calendarCells.map((cell) => {
            const isSelectable = cell.status !== "future";
            return (
              <button
                key={cell.date}
                type="button"
                disabled={!isSelectable}
                onClick={() => setSelectedPastDate(cell.date)}
                className={cn(
                  "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-xl border font-mono text-xs transition-colors disabled:cursor-default disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  !cell.inCurrentMonth &&
                    "border-dashed bg-muted/40 text-foreground/75",
                  selectedPastDate === cell.date && "ring-2 ring-ring",
                  cell.status === "logged"
                    ? "border-primary/40 bg-accent font-semibold text-accent-foreground"
                    : cell.status === "no_spending"
                      ? "border-secondary/40 bg-muted font-semibold text-foreground"
                      : cell.status === "missed"
                        ? "border-warning bg-warning-muted font-semibold text-warning"
                        : "border-border bg-background text-muted-foreground"
                )}
              >
                <span>{cell.dayNumber}</span>
              </button>
            );
          })}
        </div>

        {selectedPastDate && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/40 p-3">
            <span className="font-mono text-xs font-semibold">{selectedPastDate}</span>
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/add?date=${selectedPastDate}`}
                prefetch={false}
                className="btn-brand-primary inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t("today.addForDay", { date: selectedPastDate })}</span>
              </Link>
              <button
                type="button"
                onClick={() =>
                  void handleToggleNoSpending(
                    selectedPastDate,
                    !noSpendDatesList.includes(selectedPastDate)
                  )
                }
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
              >
                <CalendarCheck className="size-3.5" aria-hidden="true" />
                <span>{t("today.markDayNoSpending")}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {editingTx && (
        <LazyEditTransactionModal
          transaction={editingTx}
          categories={workspace.categories}
          hasHousehold={hasHousehold}
          originRect={editOriginRect}
          triggerRef={editTriggerRef}
          onClose={() => {
            setActiveTransitionTxId(editingTx.id);
            runWithViewTransition(
              motionMode,
              () => {
                setEditingTx(null);
              },
              () => {
                setActiveTransitionTxId(null);
              }
            );
          }}
          onSave={handleSaveEdit}
        />
      )}

      <FloatingAddButton open={sheetOpen} onClick={openQuickAddSheet} />
      {sheetMounted && (
        <LazyQuickAddSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          originRect={sheetOriginRect}
          triggerRef={sheetTriggerRef}
          userId={userId}
          settings={workspace.settings}
          categories={workspace.categories}
          shortcuts={workspace.shortcuts}
          transactions={workspace.transactions}
          hasHousehold={hasHousehold}
          onTransactionSaved={(tx) =>
            workspace.setTransactions((prev) => [
              tx,
              ...prev.filter((row) => row.id !== tx.id),
            ])
          }
          onTransactionRemoved={(id) =>
            workspace.setTransactions((prev) => prev.filter((r) => r.id !== id))
          }
          onShortcutCreated={(sc) => workspace.setShortcuts((prev) => [...prev, sc])}
          onShortcutDeleted={(id) =>
            workspace.setShortcuts((prev) => prev.filter((s) => s.id !== id))
          }
        />
      )}
    </div>
  );
}
