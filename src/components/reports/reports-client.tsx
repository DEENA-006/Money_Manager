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
  Target,
  Trash2,
  X,
} from "lucide-react";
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
import { APP_CONFIG } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n";
import {
  formatDateInTimezone,
  getLocalDateKeyInTimezone,
} from "@/lib/datetime/timezone";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { CategoryIcon } from "@/lib/categories/icons";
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
import {
  generateStudioReportExcelBuffer,
  generateStudioReportPdfBuffer,
} from "@/lib/export/reports";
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
import { NeedsWantsCard } from "@/components/analytics/needs-wants-card";
import { MemberFilterBar } from "@/components/household/member-filter-bar";
import { FloatingAddButton } from "@/components/transactions/floating-add-button";
import { LazyQuickAddSheet } from "@/components/transactions/lazy-overlays";
import type {
  ReportDefaultRange,
  ReportNeedWantFilter,
  ReportTab,
  ReportTxTypeFilter,
} from "@/lib/validation/phase8";
import { cn } from "@/lib/utils";

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
] as const;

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
}: ReportsClientProps) {
  const uid = React.useId().replace(/:/g, "");
  const { locale, t } = useI18n();
  const bcp47 = LOCALE_LABELS[locale].bcp47;

  const workspace = useWorkspaceData(userId, initialSettings, null, {
    budgets: initialBudgets,
    goals: initialGoals,
    plannedExpenses: [],
    loans: [],
    billsDues: [],
    unusualAlerts: [],
  });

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
  const [collapsedLegends, setCollapsedLegends] = React.useState<
    Record<string, boolean>
  >({});
  const [cacheEpoch, setCacheEpoch] = React.useState(0);
  const [sheetOpen, setSheetOpen] = React.useState(false);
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
  const [mobileChartIdx, setMobileChartIdx] = React.useState(0);

  const touchStartXRef = React.useRef<number | null>(null);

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
    setMobileChartIdx(0);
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

  const toggleLegend = (cardId: string) => {
    setCollapsedLegends((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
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
    try {
      const buf = await generateStudioReportExcelBuffer({
        report,
        categories,
        currency,
        numberFormat,
        locale,
        uncategorizedLabel: t("categories.others"),
      });
      downloadBlob(
        new Blob([buf], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        `money-manager-report-${filtersState.dateFrom}-to-${filtersState.dateTo}.xlsx`
      );
    } finally {
      setExportBusy(null);
    }
  };

  const handleExportPdf = async () => {
    setExportBusy("pdf");
    try {
      const buf = await generateStudioReportPdfBuffer({
        report,
        currency,
        numberFormat,
        locale,
        title: `Money Manager Financial Report (${filtersState.dateFrom} - ${filtersState.dateTo})`,
      });
      downloadBlob(
        new Blob([buf], { type: "application/pdf" }),
        `money-manager-report-${filtersState.dateFrom}-to-${filtersState.dateTo}.pdf`
      );
    } finally {
      setExportBusy(null);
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

  const handleSwipeTouchEnd = (endX: number) => {
    if (touchStartXRef.current === null) return;
    const dx = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) < 48) return;
    setMobileChartIdx((prev) => (dx < 0 ? (prev + 1) % 3 : (prev + 2) % 3));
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
      <div
        className="w-full min-w-0 space-y-5 print-report-root"
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const endX = e.changedTouches[0]?.clientX;
          if (typeof endX === "number") handleSwipeTouchEnd(endX);
        }}
      >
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
              <span>
                {t("reports.asOfLabel")}: {asOfFormatted}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Link
              href="/analytics"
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

        {/* Mobile Quick Swipe Chart Switcher (non-overlapping single card indicator) */}
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3 py-2 sm:hidden print:hidden">
          <span className="text-xs font-medium text-muted-foreground">
            {t("reports.swipeHint")}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={t("reports.previousChart")}
              onClick={() => setMobileChartIdx((i) => (i + 2) % 3)}
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-border bg-background"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={t("reports.nextChart")}
              onClick={() => setMobileChartIdx((i) => (i + 1) % 3)}
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-border bg-background"
            >
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* KPI Summary Strip */}
        <section
          aria-label={t("analytics.kpiSummaryLabel")}
          data-testid="reports-kpi-strip"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          <div className="card-soft-surface min-w-0 rounded-[18px] bg-card p-4">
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

          <div className="card-soft-surface min-w-0 rounded-[18px] bg-card p-4">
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

          <div className="card-soft-surface min-w-0 rounded-[18px] bg-card p-4">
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

          <div className="card-soft-surface min-w-0 rounded-[18px] bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {t("analytics.savingsRateLabel")}
            </p>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {report.totals.savingsRate !== null
                ? `${report.totals.savingsRate}%`
                : "-"}
            </p>
          </div>

          <div className="card-soft-surface min-w-0 rounded-[18px] bg-card p-4">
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

        {/* Main Charts & Reports Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
          {/* Chart 1: Overview Cashflow Bars (Week & Month) or Day Timeline */}
          {tab === "day" ? (
            <div className="w-full min-w-0 md:col-span-1 lg:col-span-6">
              <WidgetCard
                title={t("reports.dayTimelineTitle")}
                className="min-h-[320px]"
              >
                {isLoading ? (
                  <WidgetSkeleton rows={4} />
                ) : report.dayTimeline.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/30 p-6 text-center">
                    <p className="text-xs text-muted-foreground">
                      {t("analytics.dayTimelineEmpty")}
                    </p>
                    <button
                      type="button"
                      onClick={() => setSheetOpen(true)}
                      className="btn-brand-primary mt-3 min-h-10 cursor-pointer rounded-xl px-4 text-xs font-semibold"
                    >
                      {t("dashboard.addTransactionCta")}
                    </button>
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {report.dayTimeline.map((tx) => {
                      const cat = tx.category_id
                        ? categoryMap.get(tx.category_id)
                        : undefined;
                      return (
                        <li
                          key={tx.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3 py-2 text-xs"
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
          ) : (
            showOverview && (
              <div
                className={cn(
                  "w-full min-w-0 md:col-span-1 lg:col-span-6",
                  mobileChartIdx !== 0 ? "hidden sm:block" : "block"
                )}
              >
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
                    <div className="h-64 min-h-[256px] w-full min-w-0">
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
                                  <p className="font-semibold text-foreground">
                                    {pt.key}
                                  </p>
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
                            className="cursor-pointer"
                            onClick={(barData) => {
                              const k = (barData as { key?: string })?.key;
                              if (k) {
                                openDrilldown(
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
                            className="cursor-pointer"
                            onClick={(barData) => {
                              const k = (barData as { key?: string })?.key;
                              if (k) {
                                openDrilldown(
                                  `${t("reports.drilldownTitle")}: ${k}`,
                                  k.length === 7 ? { monthKey: k } : { date: k }
                                );
                              }
                            }}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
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
              </div>
            )
          )}

          {/* Chart 2: Category Breakdown Donut */}
          {showCategoryBreakdown && (
            <div
              className={cn(
                "w-full min-w-0 md:col-span-1 lg:col-span-6",
                mobileChartIdx !== 1 && tab !== "day" ? "hidden sm:block" : "block"
              )}
            >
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
                    <div className="h-52 w-full min-w-0 sm:w-52 shrink-0">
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
                          >
                            {topCategories.map((entry, idx) => (
                              <Cell
                                key={entry.categoryId}
                                fill={CHART_COLORS[idx % CHART_COLORS.length]}
                                className="cursor-pointer"
                                onClick={() =>
                                  openDrilldown(entry.label, {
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
                    </div>

                    {!collapsedLegends["category"] && (
                      <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
                        {topCategories.map((cat, idx) => (
                          <li key={cat.categoryId}>
                            <button
                              type="button"
                              onClick={() =>
                                openDrilldown(cat.label, {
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
                                    backgroundColor:
                                      CHART_COLORS[idx % CHART_COLORS.length],
                                  }}
                                />
                                <span className="truncate font-medium text-foreground">
                                  {cat.label}
                                </span>
                              </span>
                              <span className="shrink-0 font-mono font-semibold tabular-nums text-foreground">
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
            </div>
          )}

          {/* Month Tab: Cumulative Spend vs Budget Line */}
          {tab === "month" && showBudgetPace && (
            <div
              className={cn(
                "w-full min-w-0 md:col-span-1 lg:col-span-6",
                mobileChartIdx !== 2 ? "hidden sm:block" : "block"
              )}
            >
              <WidgetCard
                title={t("reports.cumulativeBudgetTitle")}
                className="min-h-[320px]"
              >
                {isLoading ? (
                  <WidgetSkeleton rows={4} />
                ) : (
                  <div className="h-64 min-h-[256px] w-full min-w-0">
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
                        {report.cumulativeBudgetSeries[0]?.budgetLineNumber !==
                          null && (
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
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </WidgetCard>
            </div>
          )}

          {/* Month Tab: 6-Month Trend */}
          {tab === "month" && showTrend6m && (
            <div className="w-full min-w-0 md:col-span-1 lg:col-span-6">
              <WidgetCard
                title={t("analytics.sixMonthTrendTitle")}
                className="min-h-[320px]"
              >
                {isLoading ? (
                  <WidgetSkeleton rows={4} />
                ) : (
                  <div className="h-64 min-h-[256px] w-full min-w-0">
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
                        />
                        <Bar
                          dataKey="expenseNumber"
                          name={t("analytics.expenseLabel")}
                          fill="var(--chart-5)"
                          radius={[4, 4, 0, 0]}
                        />
                        <Line
                          type="monotone"
                          dataKey="valueNumber"
                          name={t("analytics.balanceLabel")}
                          stroke="var(--chart-2)"
                          strokeWidth={2.5}
                          dot={{ r: 3 }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </WidgetCard>
            </div>
          )}

          {/* Extra Chart: Weekday Spend Pattern */}
          {showWeekday && (
            <div className="w-full min-w-0 md:col-span-1 lg:col-span-6">
              <WidgetCard
                title={t("reports.weekdayPatternTitle")}
                className="min-h-[300px]"
              >
                <div className="h-56 min-h-[224px] w-full min-w-0">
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
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </WidgetCard>
            </div>
          )}

          {/* Needs vs Wants Split */}
          {showNeedsWants && (
            <div className="w-full min-w-0 md:col-span-1 lg:col-span-6">
              <NeedsWantsCard
                loading={isLoading}
                error={workspace.error && transactions.length === 0}
                split={report.needsWantsSplit}
                currency={currency}
                numberFormat={numberFormat}
                locale={locale}
                onRetry={() => void workspace.reload()}
                onAddTransaction={() => setSheetOpen(true)}
              />
            </div>
          )}

          {/* Top 5 (Day) / Top 10 (Week/Month) Expenses */}
          {showTopExpenses && (
            <div className="w-full min-w-0 md:col-span-1 lg:col-span-6">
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
            <div className="w-full min-w-0 md:col-span-1 lg:col-span-6">
              <WidgetCard
                title={t("reports.goalProgressTitle")}
                className="min-h-[300px]"
              >
                <ul className="space-y-3">
                  {report.goalSummaries.slice(0, 5).map((g) => (
                    <li key={g.goal.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                          <Target
                            className="size-3.5 text-primary"
                            aria-hidden="true"
                          />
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
            <div className="w-full min-w-0 md:col-span-2 lg:col-span-12">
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
                          <th
                            key={mk}
                            className="whitespace-nowrap px-2 py-2 text-right"
                          >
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
                                      openDrilldown(`${row.label} (${mk})`, {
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
                                  { currency, numberFormat, locale }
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

      <FloatingAddButton onClick={() => setSheetOpen(true)} />
      <LazyQuickAddSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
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
    </AppShell>
  );
}
