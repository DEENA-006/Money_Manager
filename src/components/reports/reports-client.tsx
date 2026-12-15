"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Filter,
  Flame,
  Link2,
  Printer,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import {
  formatDateInTimezone,
  getLocalDateKeyInTimezone,
} from "@/lib/datetime/timezone";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { formatCurrency } from "@/lib/format/currency";
import { addDaysIso, daysInMonth } from "@/lib/recurring/schedule";
import {
  getWeekRangeForDate,
  shiftMonthKey,
  type MemberFilterValue,
  type WeekStartDay,
} from "@/lib/dashboard/aggregations";
import {
  buildReportCacheKey,
  buildStudioReport,
  getCachedStudioReport,
  invalidateReportCache,
  isReportChartVisible,
  REPORT_CACHE_INVALIDATE_EVENT,
  resolveInitialRangeForTab,
  resolveReportPresetRange,
  setCachedStudioReport,
  type ReportFilterState,
  type StudioReportModel,
} from "@/lib/reports/reports";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import type {
  LocalCategory,
  LocalSettings,
  LocalShortcut,
  LocalTransaction,
} from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import { WidgetCard, WidgetSkeleton } from "@/components/dashboard/shared-card-chrome";
import { MemberFilterBar } from "@/components/household/member-filter-bar";
import { FloatingAddButton } from "@/components/transactions/floating-add-button";
import { ChartViewportGate } from "@/components/charts/chart-viewport-gate";
import { LazyQuickAddSheet } from "@/components/transactions/lazy-overlays";
import type { ProgressStepItem } from "@/components/motion/honest-progress";
import { getElementRectSnapshot, type OriginRectSnapshot } from "@/lib/motion";
import type {
  ReportDefaultRange,
  ReportNeedWantFilter,
  ReportTab,
  ReportTxTypeFilter,
} from "@/lib/validation/phase8";
import { cn } from "@/lib/utils";

import { LazyHonestProgressBar } from "@/components/motion/lazy-celebration";

const ReportsChartsLazy = React.lazy(() =>
  import("@/components/reports/reports-charts").then((m) => ({
    default: m.ReportsCharts,
  }))
);

const REPORTS_CHARTS_FALLBACK = (
  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
    <div className="card-soft-surface min-h-[320px] rounded-[18px] bg-card p-5">
      <WidgetSkeleton rows={4} />
    </div>
    <div className="card-soft-surface min-h-[320px] rounded-[18px] bg-card p-5">
      <WidgetSkeleton rows={4} />
    </div>
  </div>
);

function LazyReportsCharts(
  props: React.ComponentProps<
    typeof import("@/components/reports/reports-charts").ReportsCharts
  >
) {
  return (
    <React.Suspense fallback={REPORTS_CHARTS_FALLBACK}>
      <ReportsChartsLazy {...props} />
    </React.Suspense>
  );
}

const ReportsDetailGridLazy = React.lazy(() =>
  import("@/components/reports/reports-detail-grid").then((m) => ({
    default: m.ReportsDetailGrid,
  }))
);

function LazyReportsDetailGrid(
  props: React.ComponentProps<
    typeof import("@/components/reports/reports-detail-grid").ReportsDetailGrid
  >
) {
  return (
    <React.Suspense fallback={null}>
      <ReportsDetailGridLazy {...props} />
    </React.Suspense>
  );
}

export interface SavedReportViewRow {
  id: string;
  name: string;
  tab: ReportTab;
  filters: {
    dateFrom: string;
    dateTo: string;
    categoryIds?: string[];
    needWant?: ReportNeedWantFilter;
    memberIds?: string[];
    txType?: ReportTxTypeFilter;
    presetRange?: ReportDefaultRange;
  };
  created_at: string;
  updated_at: string;
}

export interface ReportShareLinkRow {
  id: string;
  title: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

interface DrilldownState {
  title: string;
  transactions: LocalTransaction[];
  historyHref: string;
}

export interface ReportsClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  hasHousehold: boolean;
  initialSettings: LocalSettings | null;
  initialTransactions?: LocalTransaction[];
  initialCategories?: LocalCategory[];
  initialShortcuts?: LocalShortcut[];
  initialBudgets?: BudgetRecord[];
  initialGoals?: SavingsGoalRecord[];
  initialSavedViews?: SavedReportViewRow[];
  initialShareLinks?: ReportShareLinkRow[];
  initialTodayDate?: string;
  deferInitialSync?: boolean;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReportsClient({
  userId,
  userEmail,
  displayName = null,
  hasHousehold,
  initialSettings,
  initialTransactions = [],
  initialCategories = [],
  initialShortcuts = [],
  initialBudgets = [],
  initialGoals = [],
  initialSavedViews = [],
  initialShareLinks = [],
  initialTodayDate,
  deferInitialSync = false,
}: ReportsClientProps) {
  const { locale, t } = useI18n();
  const bcp47 = LOCALE_LABELS[locale].bcp47;

  const workspace = useWorkspaceData(
    userId,
    initialSettings,
    null,
    {
      budgets: initialBudgets,
      goals: initialGoals,
      plannedExpenses: [],
      loans: [],
      billsDues: [],
      unusualAlerts: [],
    },
    {
      categories: initialCategories,
      shortcuts: initialShortcuts,
      transactions: initialTransactions,
      deferSync: deferInitialSync,
    }
  );

  const effectiveSettings = workspace.settings ?? initialSettings;
  const timezone = effectiveSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = effectiveSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = effectiveSettings?.number_format ?? "auto";
  const weekStartDay: WeekStartDay =
    (effectiveSettings?.week_start_day as WeekStartDay | undefined) ?? "monday";

  const todayDate = React.useMemo(
    () => initialTodayDate ?? getLocalDateKeyInTimezone(new Date(), timezone),
    [initialTodayDate, timezone]
  );

  const defaultTab: ReportTab = effectiveSettings?.report_default_tab ?? "month";
  const defaultRangePreset: ReportDefaultRange =
    effectiveSettings?.report_default_range ?? "this_month";
  const visibleCharts = effectiveSettings?.report_visible_charts;

  const initialBounds = React.useMemo(() => {
    if (defaultTab === "month") {
      return resolveReportPresetRange(defaultRangePreset, todayDate);
    }
    return resolveInitialRangeForTab(defaultTab, todayDate, weekStartDay);
  }, [defaultTab, defaultRangePreset, todayDate, weekStartDay]);

  const [tab, setTab] = React.useState<ReportTab>(defaultTab);
  const [dateFrom, setDateFrom] = React.useState(initialBounds.dateFrom);
  const [dateTo, setDateTo] = React.useState(initialBounds.dateTo);
  const [selectedCategoryIds, setSelectedCategoryIds] = React.useState<string[]>([]);
  const [needWantFilter, setNeedWantFilter] =
    React.useState<ReportNeedWantFilter>("all");
  const [txTypeFilter, setTxTypeFilter] = React.useState<ReportTxTypeFilter>("all");
  const [memberFilter, setMemberFilter] = React.useState<MemberFilterValue>("all");

  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [cacheEpoch, setCacheEpoch] = React.useState(0);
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
  const [drilldown, setDrilldown] = React.useState<DrilldownState | null>(null);

  const [savedViews, setSavedViews] =
    React.useState<SavedReportViewRow[]>(initialSavedViews);
  const [newViewName, setNewViewName] = React.useState("");
  const [savingView, setSavingView] = React.useState(false);

  const [shareLinks, setShareLinks] =
    React.useState<ReportShareLinkRow[]>(initialShareLinks);
  const [sharePanelOpen, setSharePanelOpen] = React.useState(false);
  const [creatingShare, setCreatingShare] = React.useState(false);
  const [latestShareUrl, setLatestShareUrl] = React.useState<string | null>(null);
  const [copiedShareUrl, setCopiedShareUrl] = React.useState(false);
  const [exportBusy, setExportBusy] = React.useState<"pdf" | "xlsx" | null>(null);
  const [exportProgress, setExportProgress] = React.useState<{
    title: string;
    percent: number;
    steps: ProgressStepItem[];
  } | null>(null);

  React.useEffect(() => {
    const onInvalidate = () => setCacheEpoch((n) => n + 1);
    window.addEventListener(REPORT_CACHE_INVALIDATE_EVENT, onInvalidate);
    return () =>
      window.removeEventListener(REPORT_CACHE_INVALIDATE_EVENT, onInvalidate);
  }, []);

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
  const budgets =
    workspace.budgets.length > 0 || !workspace.loading
      ? workspace.budgets
      : initialBudgets;
  const goals =
    workspace.goals.length > 0 || !workspace.loading ? workspace.goals : initialGoals;

  const isLoading = workspace.loading && transactions.length === 0;
  const categoryMap = React.useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const filtersState: ReportFilterState = React.useMemo(
    () => ({
      tab,
      dateFrom: dateFrom <= dateTo ? dateFrom : dateTo,
      dateTo: dateTo >= dateFrom ? dateTo : dateFrom,
      categoryIds: selectedCategoryIds,
      needWant: needWantFilter,
      memberId: memberFilter,
      txType: txTypeFilter,
    }),
    [
      tab,
      dateFrom,
      dateTo,
      selectedCategoryIds,
      needWantFilter,
      memberFilter,
      txTypeFilter,
    ]
  );

  const report: StudioReportModel = React.useMemo(() => {
    void cacheEpoch;
    const cacheKey = buildReportCacheKey(userId, filtersState, locale, currency);
    const cached = getCachedStudioReport(cacheKey);
    if (cached && transactions.length > 0) {
      return cached;
    }

    const built = buildStudioReport({
      transactions,
      categories,
      budgets,
      goals,
      viewerUserId: userId,
      filters: filtersState,
      currency,
      locale,
      uncategorizedLabel: t("categories.others"),
      weekStartDay,
    });
    if (transactions.length > 0) {
      setCachedStudioReport(cacheKey, built);
    }
    return built;
  }, [
    cacheEpoch,
    userId,
    filtersState,
    locale,
    currency,
    transactions,
    categories,
    budgets,
    goals,
    t,
    weekStartDay,
  ]);

  const handleSelectTab = (nextTab: ReportTab) => {
    setTab(nextTab);
    const nextBounds = resolveInitialRangeForTab(nextTab, todayDate, weekStartDay);
    setDateFrom(nextBounds.dateFrom);
    setDateTo(nextBounds.dateTo);
  };

  const handleShiftPeriod = (delta: number) => {
    if (tab === "day") {
      const next = addDaysIso(dateTo, delta);
      setDateFrom(next);
      setDateTo(next);
      return;
    }
    if (tab === "week") {
      const shiftedAnchor = addDaysIso(dateFrom, delta * 7);
      const range = getWeekRangeForDate(shiftedAnchor, weekStartDay);
      setDateFrom(range.weekStart);
      setDateTo(range.weekEnd);
      return;
    }
    const nextMonth = shiftMonthKey(dateTo.slice(0, 7), delta);
    const [y, m] = nextMonth.split("-").map(Number);
    setDateFrom(`${nextMonth}-01`);
    setDateTo(`${nextMonth}-${String(daysInMonth(y, m)).padStart(2, "0")}`);
  };

  const handleApplyPreset = (preset: ReportDefaultRange) => {
    const next = resolveReportPresetRange(preset, todayDate);
    setTab("month");
    setDateFrom(next.dateFrom);
    setDateTo(next.dateTo);
  };

  const openDrilldown = React.useCallback(
    (
      title: string,
      opts?: { date?: string; monthKey?: string; categoryId?: string | null }
    ) => {
      const matched = report.dayTimeline.filter((tx) => {
        if (opts?.date && tx.tx_date !== opts.date) return false;
        if (opts?.monthKey && !tx.tx_date.startsWith(`${opts.monthKey}-`)) return false;
        if (opts && "categoryId" in opts) {
          if (opts.categoryId === null && tx.category_id !== null) return false;
          if (opts.categoryId && tx.category_id !== opts.categoryId) return false;
        }
        return true;
      });

      const params = new URLSearchParams();
      params.set("startDate", opts?.date ?? filtersState.dateFrom);
      params.set("endDate", opts?.date ?? filtersState.dateTo);
      if (opts?.categoryId) params.set("categoryId", opts.categoryId);
      if (filtersState.memberId !== "all") {
        params.set("memberId", filtersState.memberId);
      }

      setDrilldown({
        title,
        transactions: matched,
        historyHref: `/history?${params.toString()}`,
      });
    },
    [report.dayTimeline, filtersState]
  );

  const handleSaveView = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newViewName.trim() || savingView) return;
    setSavingView(true);
    try {
      const memberIds =
        memberFilter === "me" ? [userId] : memberFilter !== "all" ? [memberFilter] : [];
      const res = await fetch("/api/reports/views", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newViewName.trim(),
          tab,
          filters: {
            dateFrom: filtersState.dateFrom,
            dateTo: filtersState.dateTo,
            categoryIds: selectedCategoryIds,
            needWant: needWantFilter,
            memberIds,
            txType: txTypeFilter,
          },
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as { view: SavedReportViewRow };
        setSavedViews((prev) => [body.view, ...prev]);
        setNewViewName("");
      }
    } finally {
      setSavingView(false);
    }
  };

  const handleApplySavedView = (view: SavedReportViewRow) => {
    setTab(view.tab);
    setDateFrom(view.filters.dateFrom);
    setDateTo(view.filters.dateTo);
    setSelectedCategoryIds(view.filters.categoryIds ?? []);
    setNeedWantFilter(view.filters.needWant ?? "all");
    setTxTypeFilter(view.filters.txType ?? "all");
    const firstMember = view.filters.memberIds?.[0];
    setMemberFilter(firstMember ?? "all");
  };

  const handleDeleteSavedView = async (id: string) => {
    const res = await fetch(`/api/reports/views?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setSavedViews((prev) => prev.filter((v) => v.id !== id));
    }
  };

  const handleExportExcel = async () => {
    setExportBusy("xlsx");
    setExportProgress({
      title: t("reports.exportExcel"),
      percent: 30,
      steps: [
        { id: "read", label: t("motion.stepReadingData"), status: "done" },
        { id: "calc", label: t("motion.stepCalculatingTotals"), status: "active" },
        { id: "build", label: t("motion.stepBuildingExcel"), status: "pending" },
      ],
    });
    try {
      await Promise.resolve();
      setExportProgress({
        title: t("reports.exportExcel"),
        percent: 70,
        steps: [
          { id: "read", label: t("motion.stepReadingData"), status: "done" },
          { id: "calc", label: t("motion.stepCalculatingTotals"), status: "done" },
          { id: "build", label: t("motion.stepBuildingExcel"), status: "active" },
        ],
      });
      const { generateStudioReportExcelBuffer } = await import("@/lib/export/reports");
      const buf = await generateStudioReportExcelBuffer({
        report,
        categories,
        currency,
        numberFormat,
        locale,
        uncategorizedLabel: t("categories.others"),
      });
      setExportProgress({
        title: t("reports.exportExcel"),
        percent: 100,
        steps: [
          { id: "read", label: t("motion.stepReadingData"), status: "done" },
          { id: "calc", label: t("motion.stepCalculatingTotals"), status: "done" },
          { id: "build", label: t("motion.stepBuildingExcel"), status: "done" },
        ],
      });
      downloadBlob(
        new Blob([buf], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        `money-manager-report-${filtersState.dateFrom}-to-${filtersState.dateTo}.xlsx`
      );
    } finally {
      setExportBusy(null);
      setExportProgress(null);
    }
  };

  const handleExportPdf = async () => {
    setExportBusy("pdf");
    setExportProgress({
      title: t("reports.exportPdf"),
      percent: 30,
      steps: [
        { id: "read", label: t("motion.stepReadingData"), status: "done" },
        { id: "calc", label: t("motion.stepCalculatingTotals"), status: "active" },
        { id: "build", label: t("motion.stepBuildingPdf"), status: "pending" },
      ],
    });
    try {
      await Promise.resolve();
      setExportProgress({
        title: t("reports.exportPdf"),
        percent: 70,
        steps: [
          { id: "read", label: t("motion.stepReadingData"), status: "done" },
          { id: "calc", label: t("motion.stepCalculatingTotals"), status: "done" },
          { id: "build", label: t("motion.stepBuildingPdf"), status: "active" },
        ],
      });
      const { generateStudioReportPdfBuffer } = await import("@/lib/export/reports");
      const buf = await generateStudioReportPdfBuffer({
        report,
        currency,
        numberFormat,
        locale,
        title: `Money Manager Financial Report (${filtersState.dateFrom} - ${filtersState.dateTo})`,
      });
      setExportProgress({
        title: t("reports.exportPdf"),
        percent: 100,
        steps: [
          { id: "read", label: t("motion.stepReadingData"), status: "done" },
          { id: "calc", label: t("motion.stepCalculatingTotals"), status: "done" },
          { id: "build", label: t("motion.stepBuildingPdf"), status: "done" },
        ],
      });
      downloadBlob(
        new Blob([buf], { type: "application/pdf" }),
        `money-manager-report-${filtersState.dateFrom}-to-${filtersState.dateTo}.pdf`
      );
    } finally {
      setExportBusy(null);
      setExportProgress(null);
    }
  };

  const handleCreateShareLink = async () => {
    setCreatingShare(true);
    setCopiedShareUrl(false);
    try {
      const res = await fetch("/api/reports/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `${t("reports.title")} (${filtersState.dateFrom} - ${filtersState.dateTo})`,
          tab,
          dateFrom: filtersState.dateFrom,
          dateTo: filtersState.dateTo,
          currency,
          numberFormat,
          locale,
          totals: {
            totalIn: report.totals.incomeDecimal,
            totalOut: report.totals.expenseDecimal,
            goalTransfers: report.totals.goalTransfersDecimal,
            balance: report.totals.balanceDecimal,
            savingsRatePercent: report.totals.savingsRate,
            count: report.totals.count,
          },
          categories: report.categoryBreakdown.map((c) => ({
            label: c.label,
            totalOut: c.amountDecimal,
            percentage: c.percentage,
            count: c.count,
          })),
          asOfIso: report.asOfIso,
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as {
          share: ReportShareLinkRow;
          sharePath: string;
        };
        setShareLinks((prev) => [body.share, ...prev]);
        const fullUrl =
          typeof window !== "undefined"
            ? `${window.location.origin}${body.sharePath}`
            : body.sharePath;
        setLatestShareUrl(fullUrl);
      }
    } finally {
      setCreatingShare(false);
    }
  };

  const handleRevokeShareLink = async (id: string) => {
    const res = await fetch(`/api/reports/share?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      const nowIso = new Date().toISOString();
      setShareLinks((prev) =>
        prev.map((s) => (s.id === id ? { ...s, revoked_at: nowIso } : s))
      );
    }
  };

  const asOfFormatted = formatDateInTimezone(report.asOfIso, timezone, bcp47, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const activeCategoryChips = categories.filter((c) => !c.is_hidden);
  const topCategories = report.categoryBreakdown.slice(0, 6);
  const showOverview = isReportChartVisible(visibleCharts, "overview");
  const showCategoryBreakdown = isReportChartVisible(
    visibleCharts,
    "category_breakdown"
  );
  const showNeedsWants = isReportChartVisible(visibleCharts, "needs_wants");
  const showTrend6m = isReportChartVisible(visibleCharts, "trend_6m");
  const showBudgetPace = isReportChartVisible(visibleCharts, "budget_pace");
  const showWeekday = isReportChartVisible(visibleCharts, "weekday_pattern");
  const showTopExpenses = isReportChartVisible(visibleCharts, "top_expenses");
  const showPivot = isReportChartVisible(visibleCharts, "pivot_table");

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={timezone}
      serverPalette={effectiveSettings?.palette ?? null}
      wideLayout
    >
      <div className="w-full min-w-0 space-y-5 print-report-root">
        {/* Header + Export / Share Controls */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {t("reports.title")}
            </h1>
            <p className="mt-0.5 break-words text-sm text-muted-foreground">
              {t("reports.subtitle")}
            </p>
            <p
              data-testid="reports-as-of"
              className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
            >
              <Clock className="size-3 text-primary" aria-hidden="true" />
              <span suppressHydrationWarning>
                {t("reports.asOfLabel")}: {asOfFormatted}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Link
              href="/analytics"
              prefetch={false}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <span>{t("nav.analytics")}</span>
            </Link>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exportBusy !== null}
              data-testid="reports-export-excel"
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              <FileSpreadsheet className="size-4 text-primary" aria-hidden="true" />
              <span>{t("reports.exportExcel")}</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exportBusy !== null}
              data-testid="reports-export-pdf"
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              <FileText className="size-4 text-primary" aria-hidden="true" />
              <span>{t("reports.exportPdf")}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              data-testid="reports-print"
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <Printer className="size-4 text-primary" aria-hidden="true" />
              <span>{t("reports.printButton")}</span>
            </button>
            <button
              type="button"
              onClick={() => setSharePanelOpen((v) => !v)}
              data-testid="reports-share-toggle"
              className="btn-brand-primary inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
            >
              <Share2 className="size-4" aria-hidden="true" />
              <span>{t("reports.shareButton")}</span>
            </button>
          </div>
        </div>

        {exportProgress && (
          <LazyHonestProgressBar
            title={exportProgress.title}
            steps={exportProgress.steps}
            percent={exportProgress.percent}
          />
        )}

        {/* Period Tabs (Day | Week | Month) + Navigator + Global Filter Toggle */}
        <div className="card-soft-surface flex flex-col gap-3 rounded-2xl bg-card p-3 sm:p-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              role="tablist"
              aria-label={t("reports.tabGroupLabel")}
              className="inline-flex rounded-xl border border-border bg-background p-1"
            >
              {(["day", "week", "month"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={tab === mode}
                  data-testid={`reports-tab-${mode}`}
                  onClick={() => handleSelectTab(mode)}
                  className={cn(
                    "min-h-10 cursor-pointer rounded-lg px-3.5 text-xs font-semibold transition-colors",
                    tab === mode
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t(`analytics.modes.${mode}`)}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label={t("reports.previousPeriod")}
                onClick={() => handleShiftPeriod(-1)}
                className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background hover:bg-muted"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <span className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold tabular-nums text-foreground">
                {filtersState.dateFrom === filtersState.dateTo
                  ? filtersState.dateFrom
                  : `${filtersState.dateFrom} - ${filtersState.dateTo}`}
              </span>
              <button
                type="button"
                aria-label={t("reports.nextPeriod")}
                onClick={() => handleShiftPeriod(1)}
                className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background hover:bg-muted"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
                data-testid="reports-filters-toggle"
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
              >
                <Filter className="size-3.5 text-primary" aria-hidden="true" />
                <span>{t("reports.filtersButton")}</span>
                {filtersOpen ? (
                  <ChevronUp className="size-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Preset Ranges + Saved Views */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                "this_month",
                "last_month",
                "last_7_days",
                "last_30_days",
                "last_6_months",
              ] as const
            ).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className="min-h-9 cursor-pointer rounded-full border border-border bg-background px-3 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {t(`reports.presets.${preset}`)}
              </button>
            ))}
          </div>

          {filtersOpen && (
            <div
              data-testid="reports-global-filters"
              className="space-y-3 border-t border-border pt-3"
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                <div>
                  <label
                    htmlFor="rep-from"
                    className="mb-1 block text-[11px] font-medium text-muted-foreground"
                  >
                    {t("reports.dateFromLabel")}
                  </label>
                  <input
                    id="rep-from"
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rep-to"
                    className="mb-1 block text-[11px] font-medium text-muted-foreground"
                  >
                    {t("reports.dateToLabel")}
                  </label>
                  <input
                    id="rep-to"
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rep-type"
                    className="mb-1 block text-[11px] font-medium text-muted-foreground"
                  >
                    {t("reports.txTypeFilterLabel")}
                  </label>
                  <select
                    id="rep-type"
                    value={txTypeFilter}
                    onChange={(e) =>
                      setTxTypeFilter(e.target.value as ReportTxTypeFilter)
                    }
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-xs"
                  >
                    <option value="all">{t("history.allTypes")}</option>
                    <option value="expense">{t("add.expense")}</option>
                    <option value="income">{t("add.income")}</option>
                    <option value="goal_transfer">{t("add.goal_transfer")}</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="rep-needwant"
                    className="mb-1 block text-[11px] font-medium text-muted-foreground"
                  >
                    {t("reports.needWantFilterLabel")}
                  </label>
                  <select
                    id="rep-needwant"
                    value={needWantFilter}
                    onChange={(e) =>
                      setNeedWantFilter(e.target.value as ReportNeedWantFilter)
                    }
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-xs"
                  >
                    <option value="all">{t("reports.needWantAll")}</option>
                    <option value="need">{t("add.need")}</option>
                    <option value="want">{t("add.want")}</option>
                    <option value="untagged">
                      {t("analytics.needWantLabels.untagged")}
                    </option>
                  </select>
                </div>
              </div>

              {activeCategoryChips.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    {t("reports.categoryFilterLabel")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedCategoryIds([])}
                      className={cn(
                        "min-h-9 cursor-pointer rounded-full border px-3 text-[11px] font-semibold",
                        selectedCategoryIds.length === 0
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {t("history.allCategories")}
                    </button>
                    {activeCategoryChips.map((cat) => {
                      const active = selectedCategoryIds.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() =>
                            setSelectedCategoryIds((prev) =>
                              prev.includes(cat.id)
                                ? prev.filter((id) => id !== cat.id)
                                : [...prev, cat.id]
                            )
                          }
                          className={cn(
                            "min-h-9 cursor-pointer rounded-full border px-3 text-[11px] font-medium",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background text-foreground hover:bg-muted"
                          )}
                        >
                          {resolveCategoryLabel(cat, locale)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Saved Filter Views */}
              <div className="space-y-2 border-t border-border/70 pt-3">
                <form
                  onSubmit={handleSaveView}
                  className="flex flex-wrap items-center gap-2"
                >
                  <Bookmark className="size-4 text-primary" aria-hidden="true" />
                  <input
                    type="text"
                    value={newViewName}
                    onChange={(e) => setNewViewName(e.target.value)}
                    placeholder={t("reports.saveViewPlaceholder")}
                    data-testid="reports-save-view-input"
                    className="h-10 min-w-[180px] flex-1 rounded-xl border border-input bg-background px-3 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={savingView || !newViewName.trim()}
                    data-testid="reports-save-view-btn"
                    className="btn-brand-primary min-h-10 cursor-pointer rounded-xl px-3.5 text-xs font-semibold disabled:opacity-50"
                  >
                    {t("reports.saveViewButton")}
                  </button>
                </form>

                {savedViews.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {savedViews.map((v) => (
                      <span
                        key={v.id}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-background pl-3 pr-1 py-1 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => handleApplySavedView(v)}
                          className="cursor-pointer font-semibold text-foreground hover:text-primary"
                        >
                          {v.name}
                        </button>
                        <button
                          type="button"
                          aria-label={t("reports.deleteSavedView")}
                          onClick={() => void handleDeleteSavedView(v.id)}
                          className="flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-expense"
                        >
                          <Trash2 className="size-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {hasHousehold && workspace.householdMembers.length > 1 && (
            <MemberFilterBar
              members={workspace.householdMembers}
              currentUserId={userId}
              value={memberFilter}
              onChange={setMemberFilter}
            />
          )}
        </div>

        {/* Share 24h Link Panel */}
        {sharePanelOpen && (
          <section
            aria-label={t("reports.shareSectionTitle")}
            className="card-soft-surface space-y-3 rounded-2xl bg-card p-4 print:hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-foreground">
                  {t("reports.shareSectionTitle")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t("reports.shareSectionHint")}
                </p>
              </div>
              <button
                type="button"
                disabled={creatingShare}
                onClick={handleCreateShareLink}
                data-testid="reports-create-share-btn"
                className="btn-brand-primary inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold disabled:opacity-50"
              >
                <Link2 className="size-3.5" aria-hidden="true" />
                <span>{t("reports.createShareLink")}</span>
              </button>
            </div>

            {latestShareUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-accent/40 p-2.5 text-xs">
                <code className="break-all font-mono text-[11px] text-foreground">
                  {latestShareUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(latestShareUrl);
                    setCopiedShareUrl(true);
                  }}
                  className="min-h-9 cursor-pointer rounded-lg border border-border bg-card px-2.5 text-xs font-semibold"
                >
                  {copiedShareUrl ? t("reports.copiedLabel") : t("reports.copyLink")}
                </button>
              </div>
            )}

            {shareLinks.length > 0 && (
              <ul className="space-y-1.5">
                {shareLinks.slice(0, 5).map((s) => {
                  const isRevoked = Boolean(s.revoked_at);
                  const isExpired =
                    Date.parse(s.expires_at) <= Date.parse(report.asOfIso);
                  return (
                    <li
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">
                          {s.title}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {isRevoked
                            ? t("reports.shareRevoked")
                            : isExpired
                              ? t("reports.shareExpired")
                              : t("reports.shareActiveUntil", {
                                  date: s.expires_at.slice(0, 16).replace("T", " "),
                                })}
                        </p>
                      </div>
                      {!isRevoked && !isExpired && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeShareLink(s.id)}
                          data-testid={`revoke-share-${s.id}`}
                          className="min-h-9 cursor-pointer rounded-lg border border-border bg-card px-2.5 text-[11px] font-semibold text-expense hover:bg-muted"
                        >
                          {t("reports.revokeShare")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* KPI Summary Strip */}
        <section
          key={`rep-kpi-${tab}-${filtersState.dateFrom}`}
          aria-label={t("analytics.kpiSummaryLabel")}
          data-testid="reports-kpi-strip"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          <div
            style={{ "--stagger-index": 0 } as React.CSSProperties}
            className="card-soft-surface mm-stagger min-w-0 rounded-[18px] bg-card p-4"
          >
            <p className="text-xs font-medium text-muted-foreground">
              {t("analytics.incomeLabel")}
            </p>
            <p
              data-testid="reports-kpi-income"
              className="mt-1 font-display text-xl font-bold text-income tabular-nums"
            >
              {formatCurrency(report.totals.incomeDecimal, {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>

          <div
            style={{ "--stagger-index": 1 } as React.CSSProperties}
            className="card-soft-surface mm-stagger min-w-0 rounded-[18px] bg-card p-4"
          >
            <p className="text-xs font-medium text-muted-foreground">
              {t("analytics.expenseLabel")}
            </p>
            <p
              data-testid="reports-kpi-expense"
              className="mt-1 font-display text-xl font-bold text-expense tabular-nums"
            >
              {formatCurrency(report.totals.expenseDecimal, {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>

          <div
            style={{ "--stagger-index": 2 } as React.CSSProperties}
            className="card-soft-surface mm-stagger min-w-0 rounded-[18px] bg-card p-4"
          >
            <p className="text-xs font-medium text-muted-foreground">
              {t("analytics.balanceLabel")}
            </p>
            <p
              data-testid="reports-kpi-balance"
              className="mt-1 font-display text-xl font-bold text-foreground tabular-nums"
            >
              {formatCurrency(report.totals.balanceDecimal, {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>

          <div
            style={{ "--stagger-index": 3 } as React.CSSProperties}
            className="card-soft-surface mm-stagger min-w-0 rounded-[18px] bg-card p-4"
          >
            <p className="text-xs font-medium text-muted-foreground">
              {t("analytics.savingsRateLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {report.totals.savingsRate !== null
                ? `${report.totals.savingsRate}%`
                : "-"}
            </p>
          </div>

          <div
            style={{ "--stagger-index": 4 } as React.CSSProperties}
            className="card-soft-surface mm-stagger min-w-0 rounded-[18px] bg-card p-4"
          >
            <p className="text-xs font-medium text-muted-foreground">
              {t(`reports.comparison.${report.comparison.labelKey}`)}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {report.comparison.expenseChange.label}
            </p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {t("analytics.entryCountLabel")}: {report.totals.count}
            </p>
          </div>
        </section>

        {/* Week Busiest Day Highlight & Tab-specific highlights */}
        {tab === "week" && report.busiestSpendingDay && (
          <div className="card-soft-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card px-4 py-3">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
              <Flame className="size-4 text-primary" aria-hidden="true" />
              <span>
                {t("reports.busiestDayLabel")}: {report.busiestSpendingDay.date}
              </span>
            </span>
            <button
              type="button"
              onClick={() =>
                openDrilldown(
                  `${t("reports.busiestDayLabel")}: ${report.busiestSpendingDay?.date}`,
                  { date: report.busiestSpendingDay?.date }
                )
              }
              className="cursor-pointer font-mono text-sm font-bold text-expense tabular-nums underline-offset-2 hover:underline"
            >
              {formatCurrency(report.busiestSpendingDay.totalOutDecimal, {
                currency,
                numberFormat,
                locale,
              })}
            </button>
          </div>
        )}

        {/* Lazy-loaded Recharts Charts + Detail Grid (deferred until interaction/idle on mobile) */}
        <ChartViewportGate minHeight={360} deferUntilActive>
          <LazyReportsCharts
            tab={tab}
            report={report}
            topCategories={topCategories}
            isLoading={isLoading}
            hasError={workspace.error && transactions.length === 0}
            currency={currency}
            numberFormat={numberFormat}
            locale={locale}
            visibility={{
              showOverview,
              showCategoryBreakdown,
              showBudgetPace,
              showTrend6m,
              showWeekday,
              showNeedsWants,
            }}
            onRetry={() => void workspace.reload()}
            onAddTransaction={() => openQuickAddSheet()}
            onOpenDrilldown={openDrilldown}
          />
          <LazyReportsDetailGrid
            tab={tab}
            report={report}
            categoryMap={categoryMap}
            isLoading={isLoading}
            currency={currency}
            numberFormat={numberFormat}
            locale={locale}
            showTopExpenses={showTopExpenses}
            showPivot={showPivot}
            onAddTransaction={() => openQuickAddSheet()}
            onOpenDrilldown={openDrilldown}
          />
        </ChartViewportGate>
      </div>

      {/* Drill-down Matching Transactions Modal */}
      {drilldown && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={drilldown.title}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4 print:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrilldown(null);
          }}
        >
          <div className="card-soft-surface flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-3xl bg-card p-5 shadow-2xl sm:rounded-3xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-foreground">
                  {drilldown.title}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {drilldown.transactions.length} {t("analytics.entryCountLabel")}
                </p>
              </div>
              <button
                type="button"
                aria-label={t("common.closeMenu")}
                onClick={() => setDrilldown(null)}
                className="flex size-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-background hover:bg-muted"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
              {drilldown.transactions.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  {t("reports.noExpensesInPeriod")}
                </p>
              ) : (
                drilldown.transactions.map((tx) => {
                  const cat = tx.category_id
                    ? categoryMap.get(tx.category_id)
                    : undefined;
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">
                          {tx.item?.trim() ||
                            (cat
                              ? resolveCategoryLabel(cat, locale)
                              : t("categories.others"))}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {tx.tx_date} ·{" "}
                          {cat
                            ? resolveCategoryLabel(cat, locale)
                            : t("categories.others")}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "font-mono font-bold tabular-nums",
                          tx.type === "income" ? "text-income" : "text-expense"
                        )}
                      >
                        {formatCurrency(String(tx.amount), {
                          currency,
                          numberFormat,
                          locale,
                        })}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-4 flex items-center justify-end gap-2 border-t border-border pt-3">
              <Link
                href={drilldown.historyHref}
                prefetch={false}
                onClick={() => setDrilldown(null)}
                className="btn-brand-primary inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
              >
                <span>{t("analytics.openMatchingHistory")}</span>
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      )}

      <FloatingAddButton open={sheetOpen} onClick={openQuickAddSheet} />
      {sheetMounted && (
        <LazyQuickAddSheet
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
      )}
    </AppShell>
  );
}
