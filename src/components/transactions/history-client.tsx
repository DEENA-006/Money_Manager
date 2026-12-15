"use client";

import * as React from "react";
import Link from "next/link";
import { Filter, RotateCcw, Search, Upload, X } from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import {
  computePeriodTotals,
  filterTransactionsByMember,
  type MemberFilterValue,
} from "@/lib/dashboard/aggregations";
import type {
  LocalCategory,
  LocalSettings,
  LocalShortcut,
  LocalTransaction,
} from "@/lib/offline/db";
import {
  saveTransactionOfflineFirst,
  updateOrDeleteTransactionOfflineFirst,
} from "@/lib/offline/sync";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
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
import {
  getElementRectSnapshot,
  runWithViewTransition,
  useMotion,
  type OriginRectSnapshot,
} from "@/lib/motion";
import { ExportCard } from "@/components/export/export-card";
import { HistorySkeleton } from "@/components/ui/skeletons";

const PAGE_SIZE = 25;

export function HistoryClient({
  userId,
  userEmail,
  displayName = null,
  initialSettings,
  hasHousehold,
  initialQuery = "",
  initialStartDate = "",
  initialEndDate = "",
  initialMemberId = "all",
  initialTransactions = [],
  initialHasMore = false,
  initialSummary = null,
  initialCategories = [],
  initialShortcuts = [],
  initialPreloaded = false,
  deferInitialSync = false,
}: {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  initialSettings: LocalSettings | null;
  hasHousehold: boolean;
  initialQuery?: string;
  initialStartDate?: string;
  initialEndDate?: string;
  initialMemberId?: MemberFilterValue;
  initialTransactions?: LocalTransaction[];
  initialHasMore?: boolean;
  initialSummary?: {
    income: string;
    expense: string;
    net: string;
    count: number;
  } | null;
  initialCategories?: LocalCategory[];
  initialShortcuts?: LocalShortcut[];
  initialPreloaded?: boolean;
  deferInitialSync?: boolean;
}) {
  const workspace = useWorkspaceData(userId, initialSettings, null, null, {
    categories: initialCategories,
    shortcuts: initialShortcuts,
    transactions: initialTransactions,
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
      <HistoryBody
        userId={userId}
        hasHousehold={hasHousehold}
        workspace={workspace}
        initialQuery={initialQuery}
        initialStartDate={initialStartDate}
        initialEndDate={initialEndDate}
        initialMemberId={initialMemberId}
        initialTransactions={initialTransactions}
        initialHasMore={initialHasMore}
        initialSummary={initialSummary}
        initialPreloaded={initialPreloaded}
      />
    </AppShell>
  );
}

function HistoryBody({
  userId,
  hasHousehold,
  workspace,
  initialQuery = "",
  initialStartDate = "",
  initialEndDate = "",
  initialMemberId = "all",
  initialTransactions = [],
  initialHasMore = false,
  initialSummary = null,
  initialPreloaded = false,
}: {
  userId: string;
  hasHousehold: boolean;
  workspace: ReturnType<typeof useWorkspaceData>;
  initialQuery?: string;
  initialStartDate?: string;
  initialEndDate?: string;
  initialMemberId?: MemberFilterValue;
  initialTransactions?: LocalTransaction[];
  initialHasMore?: boolean;
  initialSummary?: {
    income: string;
    expense: string;
    net: string;
    count: number;
  } | null;
  initialPreloaded?: boolean;
}) {
  const { locale, t } = useI18n();
  const { mode: motionMode } = useMotion();
  const {
    isOnline,
    pendingCount: syncPendingCount,
    refreshSyncState,
    syncNow,
  } = useSync();
  const pendingDeletedIdsRef = React.useRef<Set<string>>(new Set());

  const timezone = workspace.settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = workspace.settings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = workspace.settings?.number_format ?? "auto";
  const todayDate = React.useMemo(
    () => getLocalDateKeyInTimezone(new Date(), timezone),
    [timezone]
  );

  const [queryText, setQueryText] = React.useState(initialQuery);
  const [showFilters, setShowFilters] = React.useState(
    Boolean(initialStartDate || initialEndDate)
  );
  const [startDate, setStartDate] = React.useState(initialStartDate);
  const [endDate, setEndDate] = React.useState(initialEndDate);
  const [categoryId, setCategoryId] = React.useState("");
  const [txType, setTxType] = React.useState<
    "" | "income" | "expense" | "goal_transfer"
  >("");
  const [needWant, setNeedWant] = React.useState<"" | "need" | "want">("");
  const [memberFilter, setMemberFilter] =
    React.useState<MemberFilterValue>(initialMemberId);
  const [serverSummary, setServerSummary] = React.useState<{
    income: string;
    expense: string;
    net: string;
    count: number;
  } | null>(initialSummary);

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

  const [items, setItems] = React.useState<LocalTransaction[]>(initialTransactions);
  const [offset, setOffset] = React.useState(initialTransactions.length);
  const [hasMore, setHasMore] = React.useState(initialHasMore);
  const [loadingPage, setLoadingPage] = React.useState(!initialPreloaded);
  const [loadError, setLoadError] = React.useState(false);
  const skipInitialFetchRef = React.useRef(initialPreloaded);
  const workspaceTxRef = React.useRef(workspace.transactions);
  React.useEffect(() => {
    workspaceTxRef.current = workspace.transactions;
  }, [workspace.transactions]);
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

  const sentinelRef = React.useRef<HTMLDivElement | null>(null);
  const categoryMap = React.useMemo(
    () => new Map(workspace.categories.map((c) => [c.id, c])),
    [workspace.categories]
  );

  const localPeriodSummary = React.useMemo(
    () =>
      computePeriodTotals({
        transactions: filterTransactionsByMember(workspace.transactions, {
          viewerUserId: userId,
          memberFilter,
        }),
        currency,
        filter: {
          queryText,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          categoryId: categoryId || undefined,
          type: txType,
          needWant,
        },
      }),
    [
      workspace.transactions,
      userId,
      memberFilter,
      currency,
      queryText,
      startDate,
      endDate,
      categoryId,
      txType,
      needWant,
    ]
  );

  const periodSummary =
    isOnline && workspace.pendingTransactionCount === 0 && serverSummary
      ? serverSummary
      : localPeriodSummary;

  const filterLocalTransactions = React.useCallback(
    (source: LocalTransaction[]) => {
      const q = queryText.trim().toLowerCase();
      return filterTransactionsByMember(source, {
        viewerUserId: userId,
        memberFilter,
      }).filter((tx) => {
        if (tx.deleted_at) return false;
        if (startDate && tx.tx_date < startDate) return false;
        if (endDate && tx.tx_date > endDate) return false;
        if (categoryId && tx.category_id !== categoryId) return false;
        if (txType && tx.type !== txType) return false;
        if (needWant && tx.need_want !== needWant) return false;
        if (q) {
          const inItem = (tx.item ?? "").toLowerCase().includes(q);
          const inNote = (tx.note ?? "").toLowerCase().includes(q);
          if (!inItem && !inNote) return false;
        }
        return true;
      });
    },
    [queryText, startDate, endDate, categoryId, txType, needWant, userId, memberFilter]
  );

  const fetchHistoryPage = React.useCallback(
    async (nextOffset: number, replace: boolean) => {
      setLoadingPage(true);
      setLoadError(false);

      if (!isOnline) {
        const filtered = filterLocalTransactions(workspaceTxRef.current);
        const slice = filtered.slice(nextOffset, nextOffset + PAGE_SIZE);
        setItems((prev) => (replace ? slice : [...prev, ...slice]));
        setOffset(nextOffset + slice.length);
        setHasMore(nextOffset + PAGE_SIZE < filtered.length);
        setLoadingPage(false);
        return;
      }

      try {
        const sp = new URLSearchParams();
        if (queryText.trim()) sp.set("q", queryText.trim());
        if (startDate) sp.set("startDate", startDate);
        if (endDate) sp.set("endDate", endDate);
        if (categoryId) sp.set("categoryId", categoryId);
        if (txType) sp.set("type", txType);
        if (needWant) sp.set("needWant", needWant);
        if (memberFilter && memberFilter !== "all") sp.set("memberId", memberFilter);
        sp.set("offset", String(nextOffset));
        sp.set("limit", String(PAGE_SIZE));

        const res = await fetch(`/api/transactions?${sp.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error("history_load_failed");
        }
        const body = (await res.json()) as {
          transactions: LocalTransaction[];
          hasMore: boolean;
          summary?: {
            income: string;
            expense: string;
            net: string;
            count: number;
          } | null;
        };
        if (replace) {
          setServerSummary(body.summary ?? null);
        }
        const visibleRows = body.transactions.filter(
          (row) => !pendingDeletedIdsRef.current.has(row.id)
        );
        setItems((prev) => (replace ? visibleRows : [...prev, ...visibleRows]));
        setOffset(nextOffset + body.transactions.length);
        setHasMore(body.hasMore);
      } catch {
        // Fallback to Dexie cached rows on network error
        const filtered = filterLocalTransactions(workspaceTxRef.current);
        if (filtered.length > 0) {
          const slice = filtered.slice(nextOffset, nextOffset + PAGE_SIZE);
          setItems((prev) => (replace ? slice : [...prev, ...slice]));
          setOffset(nextOffset + slice.length);
          setHasMore(nextOffset + PAGE_SIZE < filtered.length);
        } else {
          setLoadError(true);
        }
      } finally {
        setLoadingPage(false);
      }
    },
    [
      isOnline,
      queryText,
      startDate,
      endDate,
      categoryId,
      txType,
      needWant,
      memberFilter,
      filterLocalTransactions,
    ]
  );

  React.useEffect(() => {
    if (skipInitialFetchRef.current && isOnline && syncPendingCount === 0) {
      skipInitialFetchRef.current = false;
      return;
    }
    skipInitialFetchRef.current = false;
    const timer = window.setTimeout(() => {
      void fetchHistoryPage(0, true);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [fetchHistoryPage, isOnline, syncPendingCount]);

  // Keep preloaded history synchronized after background outbox flushes or local IndexedDB additions.
  const prevSyncPendingRef = React.useRef(syncPendingCount);
  React.useEffect(() => {
    if (!isOnline) {
      prevSyncPendingRef.current = syncPendingCount;
      return;
    }
    const pendingDropped =
      prevSyncPendingRef.current > 0 && syncPendingCount < prevSyncPendingRef.current;
    prevSyncPendingRef.current = syncPendingCount;
    if (pendingDropped) {
      void fetchHistoryPage(0, true);
    }
  }, [fetchHistoryPage, isOnline, syncPendingCount]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const onSynced = () => {
      if (isOnline) {
        void fetchHistoryPage(0, true);
      }
    };
    window.addEventListener("mm:notifications-refresh", onSynced);
    return () => {
      window.removeEventListener("mm:notifications-refresh", onSynced);
    };
  }, [fetchHistoryPage, isOnline]);

  const reconciledLocalIdsRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    if (workspace.transactions.length === 0) return;
    const localMatching = filterLocalTransactions(workspace.transactions);
    const newestLocal = localMatching[0];
    if (!newestLocal) return;
    const alreadyDisplayed = items.some(
      (row) =>
        row.id === newestLocal.id ||
        (newestLocal.client_tx_id && row.client_tx_id === newestLocal.client_tx_id)
    );
    if (
      alreadyDisplayed ||
      pendingDeletedIdsRef.current.has(newestLocal.id) ||
      reconciledLocalIdsRef.current.has(newestLocal.id)
    ) {
      return;
    }
    reconciledLocalIdsRef.current.add(newestLocal.id);
    if (!isOnline || syncPendingCount > 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchHistoryPage(0, true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    fetchHistoryPage,
    filterLocalTransactions,
    isOnline,
    items,
    syncPendingCount,
    workspace.transactions,
  ]);

  const displayedItems = React.useMemo(() => {
    if (!isOnline || syncPendingCount > 0) {
      const localMatching = filterLocalTransactions(workspace.transactions);
      const pendingExtras = localMatching.filter(
        (localTx) =>
          !items.some(
            (row) =>
              row.id === localTx.id ||
              (localTx.client_tx_id && row.client_tx_id === localTx.client_tx_id)
          )
      );
      return pendingExtras.length > 0 ? [...pendingExtras, ...items] : items;
    }
    return items;
  }, [
    filterLocalTransactions,
    isOnline,
    items,
    syncPendingCount,
    workspace.transactions,
  ]);

  // Infinite scroll IntersectionObserver
  React.useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loadingPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMore && !loadingPage) {
          void fetchHistoryPage(offset, false);
        }
      },
      { rootMargin: "120px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadingPage, offset, fetchHistoryPage]);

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
    setItems((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
    workspace.setTransactions((prev) =>
      prev.map((row) => (row.id === updated.id ? updated : row))
    );
    await refreshSyncState();
  };

  const handleDeleteTx = async (tx: LocalTransaction) => {
    pendingDeletedIdsRef.current.add(tx.id);
    await updateOrDeleteTransactionOfflineFirst(userId, tx, {
      deleted_at: new Date().toISOString(),
    });
    setItems((prev) => prev.filter((row) => row.id !== tx.id));
    workspace.setTransactions((prev) => prev.filter((row) => row.id !== tx.id));
    await refreshSyncState();
    if (isOnline) {
      await syncNow();
    }
    setToast({ message: t("today.deletedToast"), undoDeleteTx: tx });
  };

  const handleUndoDelete = async (tx: LocalTransaction) => {
    pendingDeletedIdsRef.current.delete(tx.id);
    const { transaction: restored } = await updateOrDeleteTransactionOfflineFirst(
      userId,
      tx,
      {
        deleted_at: null,
      }
    );
    setItems((prev) => [restored, ...prev]);
    workspace.setTransactions((prev) => [restored, ...prev]);
    await refreshSyncState();
    if (isOnline) {
      await syncNow();
    }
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
      setItems((prev) => [res.transaction, ...prev]);
      workspace.setTransactions((prev) => [res.transaction, ...prev]);
      await refreshSyncState();
      setToast({ message: t("today.duplicatedToast") });
    }
  };

  const clearAllFilters = () => {
    setQueryText("");
    setStartDate("");
    setEndDate("");
    setCategoryId("");
    setTxType("");
    setNeedWant("");
  };

  return (
    <div className="space-y-4 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold tracking-tight">
          {t("history.title")}
        </h1>
        <div className="flex items-center gap-2">
          <Link
            href="/import"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Upload className="size-4 text-primary" aria-hidden="true" />
            <span>{t("history.importLink")}</span>
          </Link>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Filter className="size-4 text-primary" aria-hidden="true" />
            <span>{t("history.filtersToggle")}</span>
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          type="search"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder={t("history.searchPlaceholder")}
          aria-label={t("history.searchPlaceholder")}
          className="h-12 w-full rounded-2xl border border-input bg-card pl-10 pr-10 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {queryText && (
          <button
            type="button"
            aria-label={t("add.clear")}
            onClick={() => setQueryText("")}
            className="absolute right-1 top-1/2 flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Period Totals Strip (Guaranteed identical to Dashboard & /today math) */}
      <MemberFilterBar
        members={workspace.householdMembers}
        currentUserId={userId}
        value={memberFilter}
        onChange={setMemberFilter}
      />

      <div
        aria-label={t("history.periodSummaryLabel")}
        className="grid grid-cols-3 gap-2 rounded-2xl border border-border bg-card p-3 text-xs"
      >
        <div>
          <p className="text-[11px] text-muted-foreground">{t("today.inLabel")}</p>
          <p className="font-mono font-semibold text-income tabular-nums">
            <RollingCurrency
              value={periodSummary.income}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              ready={!workspace.loading}
            />
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground">{t("today.outLabel")}</p>
          <p className="font-mono font-semibold text-expense tabular-nums">
            <RollingCurrency
              value={periodSummary.expense}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              ready={!workspace.loading}
            />
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground">{t("today.balanceLabel")}</p>
          <p className="font-display font-bold text-foreground tabular-nums">
            <RollingCurrency
              value={periodSummary.net}
              currency={currency}
              numberFormat={numberFormat}
              locale={locale}
              ready={!workspace.loading}
            />
          </p>
        </div>
      </div>

      {/* Collapsible Filter Panel */}
      {showFilters && (
        <div className="grid gap-3 rounded-3xl border border-border bg-card p-4 sm:grid-cols-2">
          <div>
            <label htmlFor="hist-start" className="mb-1 block text-xs font-medium">
              {t("history.startDate")}
            </label>
            <input
              id="hist-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
            />
          </div>
          <div>
            <label htmlFor="hist-end" className="mb-1 block text-xs font-medium">
              {t("history.endDate")}
            </label>
            <input
              id="hist-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
            />
          </div>

          <div>
            <label htmlFor="hist-cat" className="mb-1 block text-xs font-medium">
              {t("add.categoryLabel")}
            </label>
            <select
              id="hist-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            >
              <option value="">{t("history.allCategories")}</option>
              {workspace.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {resolveCategoryLabel(c, locale)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="hist-type" className="mb-1 block text-xs font-medium">
                {t("settings.categoryTypeLabel")}
              </label>
              <select
                id="hist-type"
                value={txType}
                onChange={(e) =>
                  setTxType(
                    e.target.value as "" | "income" | "expense" | "goal_transfer"
                  )
                }
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="">{t("history.allTypes")}</option>
                <option value="expense">{t("add.expense")}</option>
                <option value="income">{t("add.income")}</option>
                <option value="goal_transfer">{t("add.goal_transfer")}</option>
              </select>
            </div>
            <div>
              <label htmlFor="hist-nw" className="mb-1 block text-xs font-medium">
                {t("add.needWantLabel")}
              </label>
              <select
                id="hist-nw"
                value={needWant}
                onChange={(e) => setNeedWant(e.target.value as "" | "need" | "want")}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="">{t("history.allTags")}</option>
                <option value="need">{t("add.need")}</option>
                <option value="want">{t("add.want")}</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={clearAllFilters}
            className="min-h-11 cursor-pointer rounded-xl border border-border bg-background px-4 text-xs font-medium hover:bg-muted sm:col-span-2 sm:justify-self-start"
          >
            {t("history.clearFilters")}
          </button>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-accent px-4 py-3 text-xs font-medium text-accent-foreground"
        >
          <span>{toast.message}</span>
          {toast.undoDeleteTx && (
            <button
              type="button"
              onClick={() => void handleUndoDelete(toast.undoDeleteTx!)}
              className="min-h-9 cursor-pointer rounded-lg bg-card px-3 text-xs font-semibold text-foreground"
            >
              {t("common.undo")}
            </button>
          )}
        </div>
      )}

      {loadError ? (
        <div
          role="alert"
          className="rounded-3xl border border-destructive/40 bg-expense-muted p-6 text-center text-expense"
        >
          <p className="text-sm font-semibold">{t("history.loadError")}</p>
          <button
            type="button"
            onClick={() => void fetchHistoryPage(0, true)}
            className="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            <span>{t("common.retry")}</span>
          </button>
        </div>
      ) : loadingPage && displayedItems.length === 0 ? (
        <HistorySkeleton compact />
      ) : displayedItems.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/70 p-6 text-center">
          <p className="text-sm font-semibold">{t("history.emptyTitle")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("history.emptyBody")}</p>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border rounded-3xl border border-border bg-card">
            {displayedItems.map((tx, idx) => (
              <TransactionItemRow
                key={tx.id}
                transaction={tx}
                category={tx.category_id ? categoryMap.get(tx.category_id) : undefined}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                showDate
                staggerIndex={idx < 8 ? idx : undefined}
                currentUserId={userId}
                authorLabel={
                  tx.user_id !== userId
                    ? (memberNameById.get(tx.user_id) ?? null)
                    : null
                }
                onEdit={openEditWithTransition}
                sharedTransitionActive={activeTransitionTxId === tx.id}
                onDuplicate={(row) => void handleDuplicateTx(row)}
                onDelete={(row) => void handleDeleteTx(row)}
              />
            ))}
          </ul>

          <div ref={sentinelRef} className="flex justify-center py-2">
            {loadingPage ? (
              <div className="w-full">
                <HistorySkeleton compact />
              </div>
            ) : hasMore ? (
              <button
                type="button"
                onClick={() => void fetchHistoryPage(offset, false)}
                className="min-h-11 cursor-pointer rounded-xl border border-border bg-card px-4 text-xs font-medium hover:bg-muted"
              >
                {t("history.loadMore")}
              </button>
            ) : (
              <p className="text-xs text-muted-foreground">{t("history.endOfList")}</p>
            )}
          </div>
        </>
      )}

      <ExportCard
        transactions={workspace.transactions}
        categories={workspace.categories}
        currency={currency}
        numberFormat={numberFormat}
        todayDate={todayDate}
      />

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
          onTransactionSaved={(tx) => {
            setItems((prev) => [tx, ...prev]);
            workspace.setTransactions((prev) => [tx, ...prev]);
          }}
          onTransactionRemoved={(id) => {
            setItems((prev) => prev.filter((r) => r.id !== id));
            workspace.setTransactions((prev) => prev.filter((r) => r.id !== id));
          }}
          onShortcutCreated={(sc) => workspace.setShortcuts((prev) => [...prev, sc])}
          onShortcutDeleted={(id) =>
            workspace.setShortcuts((prev) => prev.filter((s) => s.id !== id))
          }
        />
      )}
    </div>
  );
}
