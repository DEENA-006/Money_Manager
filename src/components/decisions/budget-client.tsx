"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  PieChart,
  Plus,
  Trash2,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import {
  computeBudgetProgressList,
  computeMonthlyExpenseByCategory,
  type BudgetSeverity,
} from "@/lib/decisions/budgets";
import { computeDaysUntilDate } from "@/lib/decisions/loans";
import type {
  BudgetRecord,
  Phase4WorkspaceBundle,
  PlannedExpenseRecord,
} from "@/lib/decisions/types";
import { formatCurrency } from "@/lib/format/currency";
import { minorToDecimalString, parseDecimalMoneyToMinor } from "@/lib/money/amount";
import type {
  LocalCategory,
  LocalSettings,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import { WidgetCard } from "@/components/dashboard/shared-card-chrome";
import { cn } from "@/lib/utils";

export function budgetSeverityBarClass(severity: BudgetSeverity): string {
  if (severity === "safe") return "bg-budget-safe";
  if (severity === "warn") return "bg-budget-warn";
  return "bg-budget-over";
}

export function budgetSeverityTextClass(severity: BudgetSeverity): string {
  if (severity === "safe") return "text-budget-safe";
  if (severity === "warn") return "text-budget-warn";
  return "text-budget-over";
}

export interface BudgetClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  initialSettings: LocalSettings | null;
  initialTransactions?: LocalTransaction[];
  initialCategories?: LocalCategory[];
  initialSummaries?: LocalSummaryCache | null;
  initialDecisions?: Phase4WorkspaceBundle;
  initialTodayDate?: string;
}

export function BudgetClient({
  userId,
  userEmail,
  displayName = null,
  initialSettings,
  initialTransactions = [],
  initialCategories = [],
  initialSummaries = null,
  initialDecisions,
  initialTodayDate,
}: BudgetClientProps) {
  const { locale, t } = useI18n();
  const workspace = useWorkspaceData(
    userId,
    initialSettings,
    initialSummaries,
    initialDecisions
  );

  const effectiveSettings = workspace.settings ?? initialSettings;
  const timezone = effectiveSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = effectiveSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = effectiveSettings?.number_format ?? "auto";
  const todayDate = React.useMemo(
    () => initialTodayDate ?? getLocalDateKeyInTimezone(new Date(), timezone),
    [initialTodayDate, timezone]
  );
  const currentMonthKey = todayDate.slice(0, 7);

  const activeCategories =
    workspace.categories.length > 0 || !workspace.loading
      ? workspace.categories
      : initialCategories;
  const activeTransactions =
    workspace.transactions.length > 0 || !workspace.loading
      ? workspace.transactions
      : initialTransactions;
  const activeSummaries = workspace.summaries ?? initialSummaries;
  const activeBudgets = React.useMemo(
    () =>
      workspace.budgets.length > 0 || !workspace.loading
        ? workspace.budgets
        : (initialDecisions?.budgets ?? []),
    [workspace.budgets, workspace.loading, initialDecisions]
  );
  const activePlanned = React.useMemo(
    () =>
      workspace.plannedExpenses.length > 0 || !workspace.loading
        ? workspace.plannedExpenses
        : (initialDecisions?.plannedExpenses ?? []),
    [workspace.plannedExpenses, workspace.loading, initialDecisions]
  );

  const expenseCategories = React.useMemo(
    () => activeCategories.filter((c) => !c.is_hidden && c.type === "expense"),
    [activeCategories]
  );

  const isMultiMemberHousehold = workspace.householdMembers.length > 1;
  const canShareWithHousehold = Boolean(
    effectiveSettings?.active_household_id || workspace.householdMembers.length > 0
  );

  const personalExpenseSplit = React.useMemo(
    () =>
      computeMonthlyExpenseByCategory({
        transactions: isMultiMemberHousehold
          ? activeTransactions.filter((tx) => tx.user_id === userId)
          : activeTransactions,
        categories: activeCategories,
        summaryCache: isMultiMemberHousehold ? null : activeSummaries,
        monthKey: currentMonthKey,
        currency,
        pendingTransactionCount: workspace.pendingTransactionCount,
      }),
    [
      isMultiMemberHousehold,
      activeTransactions,
      userId,
      activeCategories,
      activeSummaries,
      currentMonthKey,
      currency,
      workspace.pendingTransactionCount,
    ]
  );

  const householdExpenseSplit = React.useMemo(
    () =>
      computeMonthlyExpenseByCategory({
        transactions: activeTransactions,
        categories: activeCategories,
        summaryCache: isMultiMemberHousehold ? null : activeSummaries,
        monthKey: currentMonthKey,
        currency,
        pendingTransactionCount: workspace.pendingTransactionCount,
      }),
    [
      activeTransactions,
      activeCategories,
      isMultiMemberHousehold,
      activeSummaries,
      currentMonthKey,
      currency,
      workspace.pendingTransactionCount,
    ]
  );

  const budgetById = React.useMemo(
    () => new Map(activeBudgets.map((b) => [b.id, b])),
    [activeBudgets]
  );

  const progressList = React.useMemo(() => {
    const personalBudgets = activeBudgets.filter((b) => !b.household_id);
    const sharedBudgets = activeBudgets.filter((b) => Boolean(b.household_id));
    const personalItems = computeBudgetProgressList({
      budgets: personalBudgets,
      categories: activeCategories,
      totalExpenseMinor: personalExpenseSplit.totalExpenseMinor,
      byCategory: personalExpenseSplit.byCategory,
      currency,
      locale,
      overallLabel: t("decisions.overallBudgetLabel"),
      uncategorizedLabel: t("categories.others"),
    });
    const sharedItems = computeBudgetProgressList({
      budgets: sharedBudgets,
      categories: activeCategories,
      totalExpenseMinor: householdExpenseSplit.totalExpenseMinor,
      byCategory: householdExpenseSplit.byCategory,
      currency,
      locale,
      overallLabel: t("decisions.overallBudgetLabel"),
      uncategorizedLabel: t("categories.others"),
    });
    return [...personalItems, ...sharedItems].sort((a, b) => {
      if (a.isOverall !== b.isOverall) return a.isOverall ? -1 : 1;
      if (b.percentage !== a.percentage) return b.percentage - a.percentage;
      return a.label.localeCompare(b.label);
    });
  }, [
    activeBudgets,
    activeCategories,
    personalExpenseSplit,
    householdExpenseSplit,
    currency,
    locale,
    t,
  ]);

  const [scopeCatId, setScopeCatId] = React.useState<string>("__overall__");
  const [limitAmount, setLimitAmount] = React.useState("");
  const [alert80, setAlert80] = React.useState(true);
  const [alert100, setAlert100] = React.useState(true);
  const [shareWithHousehold, setShareWithHousehold] = React.useState(false);
  const [savingBudget, setSavingBudget] = React.useState(false);
  const [budgetError, setBudgetError] = React.useState<string | null>(null);

  const [plannedName, setPlannedName] = React.useState("");
  const [plannedAmount, setPlannedAmount] = React.useState("");
  const [plannedDate, setPlannedDate] = React.useState(todayDate);
  const [plannedNotes, setPlannedNotes] = React.useState("");
  const [savingPlanned, setSavingPlanned] = React.useState(false);
  const [plannedError, setPlannedError] = React.useState<string | null>(null);

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setBudgetError(null);
    const trimmed = limitAmount.trim();
    if (!trimmed) {
      setBudgetError(t("validation.required"));
      return;
    }
    setSavingBudget(true);
    try {
      const res = await fetch("/api/budgets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_id: scopeCatId === "__overall__" ? null : scopeCatId,
          amount: trimmed,
          period: "monthly",
          alert_80_enabled: alert80,
          alert_100_enabled: alert100,
          share_with_household: canShareWithHousehold && shareWithHousehold,
        }),
      });
      const json = (await res.json()) as { budget?: BudgetRecord; error?: string };
      if (!res.ok || !json.budget) {
        setBudgetError(json.error ?? t("common.errorTitle"));
        return;
      }
      const saved = json.budget;
      workspace.setBudgets((prev) => [saved, ...prev.filter((b) => b.id !== saved.id)]);
      setLimitAmount("");
      void workspace.reload();
    } catch {
      setBudgetError(t("common.errorTitle"));
    } finally {
      setSavingBudget(false);
    }
  };

  const handleDeleteBudget = async (id: string) => {
    const res = await fetch(`/api/budgets/${id}`, { method: "DELETE" });
    if (res.ok) {
      workspace.setBudgets((prev) => prev.filter((b) => b.id !== id));
    }
  };

  const handleSavePlanned = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlannedError(null);
    if (!plannedName.trim() || !plannedAmount.trim()) {
      setPlannedError(t("validation.required"));
      return;
    }
    setSavingPlanned(true);
    try {
      const res = await fetch("/api/planned-expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: plannedName.trim(),
          amount: plannedAmount.trim(),
          planned_date: plannedDate,
          notes: plannedNotes.trim() || null,
        }),
      });
      const json = (await res.json()) as {
        plannedExpense?: PlannedExpenseRecord;
        error?: string;
      };
      if (!res.ok || !json.plannedExpense) {
        setPlannedError(json.error ?? t("common.errorTitle"));
        return;
      }
      const saved = json.plannedExpense;
      workspace.setPlannedExpenses((prev) => [...prev, saved]);
      setPlannedName("");
      setPlannedAmount("");
      setPlannedNotes("");
    } catch {
      setPlannedError(t("common.errorTitle"));
    } finally {
      setSavingPlanned(false);
    }
  };

  const handleCompletePlanned = async (item: PlannedExpenseRecord) => {
    const res = await fetch(`/api/planned-expenses/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "completed", create_transaction: true }),
    });
    if (res.ok) {
      workspace.setPlannedExpenses((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, status: "completed" } : p))
      );
      void workspace.reload();
    }
  };

  const handleDeletePlanned = async (id: string) => {
    const res = await fetch(`/api/planned-expenses/${id}`, { method: "DELETE" });
    if (res.ok) {
      workspace.setPlannedExpenses((prev) => prev.filter((p) => p.id !== id));
    }
  };

  const openPlannedList = activePlanned.filter((p) => p.status === "planned");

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
              {t("decisions.budgetTitle")}
            </h1>
            <p className="mt-0.5 break-words text-sm text-muted-foreground">
              {t("decisions.budgetSubtitle")}
            </p>
          </div>
          <Link
            href="/balance"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <span>{t("nav.balance")}</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
          <div className="w-full min-w-0 md:col-span-1 lg:col-span-5">
            <WidgetCard title={t("decisions.addBudgetTitle")}>
              <form onSubmit={handleSaveBudget} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label
                    htmlFor="budget-scope"
                    className="block text-xs font-semibold text-foreground"
                  >
                    {t("decisions.categoryOrOverallLabel")}
                  </label>
                  <select
                    id="budget-scope"
                    value={scopeCatId}
                    onChange={(e) => setScopeCatId(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="__overall__">
                      {t("decisions.overallBudgetLabel")}
                    </option>
                    {expenseCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {resolveCategoryLabel(cat, locale)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="budget-limit"
                    className="block text-xs font-semibold text-foreground"
                  >
                    {t("decisions.limitAmountLabel")}
                  </label>
                  <input
                    id="budget-limit"
                    type="text"
                    inputMode="decimal"
                    value={limitAmount}
                    onChange={(e) => setLimitAmount(e.target.value)}
                    placeholder="5000"
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="space-y-2">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={alert80}
                      onChange={(e) => setAlert80(e.target.checked)}
                      className="size-4 accent-primary"
                    />
                    <span>{t("decisions.alert80Toggle")}</span>
                  </label>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={alert100}
                      onChange={(e) => setAlert100(e.target.checked)}
                      className="size-4 accent-primary"
                    />
                    <span>{t("decisions.alert100Toggle")}</span>
                  </label>
                  {canShareWithHousehold && (
                    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
                      <input
                        type="checkbox"
                        checked={shareWithHousehold}
                        onChange={(e) => setShareWithHousehold(e.target.checked)}
                        className="size-4 accent-primary"
                      />
                      <span>{t("decisions.shareWithHousehold")}</span>
                    </label>
                  )}
                </div>

                {budgetError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {budgetError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingBudget}
                  className="btn-gold-gradient inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>{t("decisions.saveBudgetButton")}</span>
                </button>
              </form>
            </WidgetCard>
          </div>

          <div className="w-full min-w-0 md:col-span-1 lg:col-span-7">
            <WidgetCard title={t("dashboard.monthlyBudgetTitle")}>
              {progressList.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center">
                  <span className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
                    <PieChart className="size-5" aria-hidden="true" />
                  </span>
                  <p className="mt-3 max-w-xs text-xs text-muted-foreground">
                    {t("decisions.noBudgetsBody")}
                  </p>
                </div>
              ) : (
                <ul className="space-y-4">
                  {progressList.map((item) => {
                    const sourceBudget = budgetById.get(item.id);
                    const isShared = Boolean(sourceBudget?.household_id);
                    const isOwner = !sourceBudget || sourceBudget.user_id === userId;
                    const overMinor =
                      item.remainingMinor < BigInt(0)
                        ? -item.remainingMinor
                        : BigInt(0);
                    const isOver = item.severity === "over" || item.reached100;
                    return (
                      <li
                        key={item.id}
                        data-testid={`budget-row-${item.isOverall ? "overall" : item.categoryId}`}
                        data-over-budget={isOver ? "true" : "false"}
                        className={cn(
                          "rounded-2xl border p-3.5",
                          isOver
                            ? "mm-overbudget-pulse border-destructive/60 bg-expense-muted/45 ring-1 ring-destructive/30"
                            : "border-border bg-background/60"
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-semibold text-foreground">
                                {item.label}
                              </span>
                              {isShared && (
                                <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                                  {t("decisions.sharedHouseholdBadge")}
                                </span>
                              )}
                              {isOver && (
                                <span
                                  data-testid="over-budget-highlight-badge"
                                  className="inline-flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold text-destructive-foreground"
                                >
                                  <AlertTriangle
                                    className="size-3"
                                    aria-hidden="true"
                                  />
                                  {t("decisions.overBudgetBadge")}
                                </span>
                              )}
                              {!item.reached100 && item.reached80 && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-warning-muted px-2 py-0.5 text-[10px] font-semibold text-budget-warn">
                                  <AlertTriangle
                                    className="size-3"
                                    aria-hidden="true"
                                  />
                                  {t("decisions.warning80Badge")}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                              {t("decisions.spentOfLimit", {
                                spent: formatCurrency(item.spentDecimal, {
                                  currency,
                                  numberFormat,
                                  locale,
                                }),
                                limit: formatCurrency(item.limitDecimal, {
                                  currency,
                                  numberFormat,
                                  locale,
                                }),
                              })}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                "font-mono text-xs font-bold tabular-nums",
                                budgetSeverityTextClass(item.severity)
                              )}
                            >
                              {item.percentage}%
                            </span>
                            {isOwner && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteBudget(item.id)}
                                aria-label={`${t("decisions.deleteBudget")} ${item.label}`}
                                className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border text-muted-foreground hover:bg-muted hover:text-destructive"
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div
                          role="progressbar"
                          aria-valuenow={Math.round(item.percentage)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={item.label}
                          className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-muted"
                        >
                          <div
                            data-severity={item.severity}
                            className={cn(
                              "h-full rounded-full transition-all",
                              budgetSeverityBarClass(item.severity)
                            )}
                            style={{ width: `${item.clampedBarPct}%` }}
                          />
                        </div>

                        <p className="mt-1.5 text-[11px] text-muted-foreground">
                          {item.remainingMinor >= BigInt(0)
                            ? t("decisions.remainingLabel", {
                                amount: formatCurrency(item.remainingDecimal, {
                                  currency,
                                  numberFormat,
                                  locale,
                                }),
                              })
                            : t("decisions.overByLabel", {
                                amount: formatCurrency(
                                  minorToDecimalString(overMinor, currency),
                                  { currency, numberFormat, locale }
                                ),
                              })}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </WidgetCard>
          </div>
        </div>

        {/* Upcoming Big Expenses section */}
        <section
          id="planned"
          className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12"
        >
          <div className="w-full min-w-0 md:col-span-1 lg:col-span-5">
            <WidgetCard
              title={t("decisions.plannedTitle")}
              subtitle={t("decisions.plannedSubtitle")}
            >
              <form onSubmit={handleSavePlanned} className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="planned-name"
                    className="block text-xs font-semibold text-foreground"
                  >
                    {t("decisions.plannedNameLabel")}
                  </label>
                  <input
                    id="planned-name"
                    type="text"
                    value={plannedName}
                    onChange={(e) => setPlannedName(e.target.value)}
                    placeholder="School fees / Festival"
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="planned-amount"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.plannedAmountLabel")}
                    </label>
                    <input
                      id="planned-amount"
                      type="text"
                      inputMode="decimal"
                      value={plannedAmount}
                      onChange={(e) => setPlannedAmount(e.target.value)}
                      placeholder="3000"
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="planned-date"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.plannedDateLabel")}
                    </label>
                    <input
                      id="planned-date"
                      type="date"
                      value={plannedDate}
                      onChange={(e) => setPlannedDate(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="planned-notes"
                    className="block text-xs font-semibold text-foreground"
                  >
                    {t("decisions.plannedNotesLabel")}
                  </label>
                  <input
                    id="planned-notes"
                    type="text"
                    value={plannedNotes}
                    onChange={(e) => setPlannedNotes(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                {plannedError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {plannedError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingPlanned}
                  className="btn-brand-primary inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                >
                  <Calendar className="size-4" aria-hidden="true" />
                  <span>{t("decisions.addPlannedButton")}</span>
                </button>
              </form>
            </WidgetCard>
          </div>

          <div className="w-full min-w-0 md:col-span-1 lg:col-span-7">
            <WidgetCard title={t("decisions.plannedTitle")}>
              {openPlannedList.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center">
                  <p className="text-xs text-muted-foreground">
                    {t("decisions.plannedEmpty")}
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {openPlannedList.map((item) => {
                    const daysLeft = computeDaysUntilDate(item.planned_date, todayDate);
                    const amt = minorToDecimalString(
                      parseDecimalMoneyToMinor(String(item.amount), currency),
                      currency
                    );
                    return (
                      <li
                        key={item.id}
                        className="flex flex-col gap-3 rounded-2xl border border-border bg-background/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-foreground">
                              {item.name}
                            </span>
                            <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                              {daysLeft === 0
                                ? t("decisions.dueTodayBadge")
                                : daysLeft > 0
                                  ? t("decisions.dueInDaysBadge", { days: daysLeft })
                                  : t("decisions.overdueDaysBadge", {
                                      days: Math.abs(daysLeft),
                                    })}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {item.planned_date}
                            {item.notes ? ` · ${item.notes}` : ""}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-foreground tabular-nums">
                            {formatCurrency(amt, { currency, numberFormat, locale })}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCompletePlanned(item)}
                            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-primary hover:bg-muted"
                          >
                            <CheckCircle2 className="size-3.5" aria-hidden="true" />
                            <span>{t("decisions.markCompleted")}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePlanned(item.id)}
                            aria-label={`${t("decisions.cancelPlanned")} ${item.name}`}
                            className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border text-muted-foreground hover:bg-muted hover:text-destructive"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </WidgetCard>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
