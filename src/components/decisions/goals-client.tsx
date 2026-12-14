"use client";

import * as React from "react";
import {
  ArrowRightLeft,
  PiggyBank,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { computePeriodTotals } from "@/lib/dashboard/aggregations";
import {
  computeEmergencyFundCoverage,
  computeGoalProgress,
  computeLeftoverSplitAllocation,
} from "@/lib/decisions/goals";
import type {
  GoalTypeSuggestion,
  Phase4WorkspaceBundle,
  SavingsGoalRecord,
} from "@/lib/decisions/types";
import { formatCurrency } from "@/lib/format/currency";
import {
  minorToDecimalString,
  parseDecimalMoneyToMinor,
  subtractMinor,
} from "@/lib/money/amount";
import type {
  LocalSettings,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import { WidgetCard } from "@/components/dashboard/shared-card-chrome";
import { LazyMilestoneCelebration } from "@/components/motion/lazy-celebration";
import {
  claimNextUncelebratedMilestone,
  evaluateGoalReachedMilestone,
  type MilestoneEvent,
} from "@/lib/motion";
import { cn } from "@/lib/utils";

const GOAL_SUGGESTIONS: readonly GoalTypeSuggestion[] = [
  "savings",
  "investment",
  "emergency_fund",
  "training",
] as const;

export interface GoalsClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  initialSettings: LocalSettings | null;
  initialTransactions?: LocalTransaction[];
  initialSummaries?: LocalSummaryCache | null;
  initialDecisions?: Phase4WorkspaceBundle;
  initialTodayDate?: string;
}

export function GoalsClient({
  userId,
  userEmail,
  displayName = null,
  initialSettings,
  initialTransactions = [],
  initialSummaries = null,
  initialDecisions,
  initialTodayDate,
}: GoalsClientProps) {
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

  const activeTransactions =
    workspace.transactions.length > 0 || !workspace.loading
      ? workspace.transactions
      : initialTransactions;
  const activeSummaries = workspace.summaries ?? initialSummaries;
  const activeGoals = React.useMemo(
    () =>
      workspace.goals.length > 0 || !workspace.loading
        ? workspace.goals
        : (initialDecisions?.goals ?? []),
    [workspace.goals, workspace.loading, initialDecisions]
  );

  const canShareWithHousehold = Boolean(
    effectiveSettings?.active_household_id || workspace.householdMembers.length > 0
  );

  const [goalType, setGoalType] = React.useState<GoalTypeSuggestion>("savings");
  const [goalName, setGoalName] = React.useState("");
  const [targetAmount, setTargetAmount] = React.useState("");
  const [savedAmount, setSavedAmount] = React.useState("0");
  const [targetDate, setTargetDate] = React.useState("");
  const [shareWithHousehold, setShareWithHousehold] = React.useState(false);
  const [savingGoal, setSavingGoal] = React.useState(false);
  const [goalError, setGoalError] = React.useState<string | null>(null);

  const [contribInputs, setContribInputs] = React.useState<Record<string, string>>({});
  const [splitPcts, setSplitPcts] = React.useState<Record<string, number>>({});
  const [applyingSplit, setApplyingSplit] = React.useState(false);
  const [splitMessage, setSplitMessage] = React.useState<string | null>(null);
  const [activeCelebration, setActiveCelebration] =
    React.useState<MilestoneEvent | null>(null);

  React.useEffect(() => {
    if (workspace.loading || activeGoals.length === 0 || activeCelebration) return;
    const candidate = evaluateGoalReachedMilestone(activeGoals, currency);
    if (!candidate) return;
    const timer = window.setTimeout(() => {
      const next = claimNextUncelebratedMilestone(userId, [candidate]);
      if (next) {
        setActiveCelebration(next);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [workspace.loading, activeGoals, currency, userId, activeCelebration]);

  const effectiveSplitPcts = React.useMemo(() => {
    const next: Record<string, number> = {};
    for (const g of activeGoals) {
      next[g.id] = splitPcts[g.id] ?? (Number(g.leftover_split_pct) || 0);
    }
    return next;
  }, [activeGoals, splitPcts]);

  const recommendedLeftoverGoalId = React.useMemo(() => {
    if (activeGoals.length === 0) return null;
    const emergencyGoal = activeGoals.find(
      (g) => g.goal_type === "emergency_fund" && (effectiveSplitPcts[g.id] ?? 0) > 0
    );
    if (emergencyGoal) return emergencyGoal.id;
    let bestId: string | null = null;
    let bestScore = -1;
    for (const g of activeGoals) {
      const pct = effectiveSplitPcts[g.id] ?? 0;
      if (pct > bestScore) {
        bestScore = pct;
        bestId = g.id;
      }
    }
    return bestId ?? activeGoals[0]?.id ?? null;
  }, [activeGoals, effectiveSplitPcts]);

  const emergencyCoverage = React.useMemo(
    () =>
      computeEmergencyFundCoverage({
        goals: activeGoals,
        transactions: activeTransactions,
        summaryCache: activeSummaries,
        todayDate,
        currency,
      }),
    [activeGoals, activeTransactions, activeSummaries, todayDate, currency]
  );

  // Month leftover = Month Net (income - expense) - month goal_transfer transfers already made
  const leftoverInfo = React.useMemo(() => {
    const cached =
      workspace.pendingTransactionCount === 0
        ? activeSummaries?.monthly.find((m) => m.month_key === currentMonthKey)
        : undefined;
    const netMinor = cached
      ? subtractMinor(
          parseDecimalMoneyToMinor(String(cached.total_in), currency),
          parseDecimalMoneyToMinor(String(cached.total_out), currency)
        )
      : computePeriodTotals({
          transactions: activeTransactions,
          currency,
          filter: { monthKey: currentMonthKey },
        }).netMinor;

    let alreadyTransferred = BigInt(0);
    for (const tx of activeTransactions) {
      if (
        !tx.deleted_at &&
        tx.type === "goal_transfer" &&
        tx.tx_date.startsWith(`${currentMonthKey}-`)
      ) {
        alreadyTransferred += parseDecimalMoneyToMinor(
          String(tx.amount),
          tx.currency || currency
        );
      }
    }

    const available =
      netMinor > alreadyTransferred
        ? subtractMinor(netMinor, alreadyTransferred)
        : BigInt(0);
    return { netMinor, alreadyTransferred, availableMinor: available };
  }, [
    activeSummaries,
    activeTransactions,
    currency,
    currentMonthKey,
    workspace.pendingTransactionCount,
  ]);

  const splitPreview = React.useMemo(
    () =>
      computeLeftoverSplitAllocation({
        totalLeftoverMinor: leftoverInfo.availableMinor,
        goals: activeGoals,
        percentageMap: effectiveSplitPcts,
        currency,
      }),
    [leftoverInfo.availableMinor, activeGoals, effectiveSplitPcts, currency]
  );

  const handleSelectSuggestion = (type: GoalTypeSuggestion) => {
    setGoalType(type);
    if (
      !goalName.trim() ||
      GOAL_SUGGESTIONS.some((s) => t(`decisions.goalTypes.${s}`) === goalName.trim())
    ) {
      setGoalName(t(`decisions.goalTypes.${type}`));
    }
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setGoalError(null);
    if (!goalName.trim() || !targetAmount.trim()) {
      setGoalError(t("validation.required"));
      return;
    }
    setSavingGoal(true);
    try {
      const res = await fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: goalName.trim(),
          goal_type: goalType,
          target_amount: targetAmount.trim(),
          current_amount: savedAmount.trim() || "0",
          target_date: targetDate || null,
          share_with_household: canShareWithHousehold && shareWithHousehold,
        }),
      });
      const json = (await res.json()) as { goal?: SavingsGoalRecord; error?: string };
      if (!res.ok || !json.goal) {
        setGoalError(json.error ?? t("common.errorTitle"));
        return;
      }
      const created = json.goal;
      workspace.setGoals((prev) => [...prev, created]);
      setGoalName("");
      setTargetAmount("");
      setSavedAmount("0");
      setTargetDate("");
    } catch {
      setGoalError(t("common.errorTitle"));
    } finally {
      setSavingGoal(false);
    }
  };

  const handleContribute = async (goalId: string) => {
    const raw = (contribInputs[goalId] ?? "").trim();
    if (!raw) return;
    const res = await fetch(`/api/goals/${goalId}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: raw, tx_date: todayDate }),
    });
    const json = (await res.json()) as {
      goal?: SavingsGoalRecord;
      transaction?: LocalTransaction;
    };
    if (res.ok && json.goal) {
      workspace.setGoals((prev) => prev.map((g) => (g.id === goalId ? json.goal! : g)));
      if (json.transaction) {
        workspace.setTransactions((prev) => [json.transaction!, ...prev]);
      }
      setContribInputs((prev) => ({ ...prev, [goalId]: "" }));
    }
  };

  const handleDeleteGoal = async (goalId: string) => {
    const res = await fetch(`/api/goals/${goalId}`, { method: "DELETE" });
    if (res.ok) {
      workspace.setGoals((prev) => prev.filter((g) => g.id !== goalId));
    }
  };

  const handleEqualSplit = () => {
    if (activeGoals.length === 0) return;
    const base = Math.floor(10000 / activeGoals.length) / 100;
    const next: Record<string, number> = {};
    let used = 0;
    activeGoals.forEach((g, idx) => {
      if (idx === activeGoals.length - 1) {
        next[g.id] = Math.round((100 - used) * 100) / 100;
      } else {
        next[g.id] = base;
        used += base;
      }
    });
    setSplitPcts(next);
  };

  const handleApplySplit = async () => {
    setSplitMessage(null);
    if (leftoverInfo.availableMinor <= BigInt(0) || activeGoals.length === 0) return;
    if (splitPreview.totalPercentage > 100.01) {
      setSplitMessage(t("validation.splitExceeds100"));
      return;
    }
    setApplyingSplit(true);
    try {
      const res = await fetch("/api/goals/leftover-split", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          total_amount: minorToDecimalString(leftoverInfo.availableMinor, currency),
          tx_date: todayDate,
          allocations: activeGoals.map((g) => ({
            goal_id: g.id,
            percentage: effectiveSplitPcts[g.id] ?? 0,
          })),
        }),
      });
      const json = (await res.json()) as {
        goals?: SavingsGoalRecord[];
        transactions?: LocalTransaction[];
        totalAllocated?: string;
        error?: string;
      };
      if (res.ok && json.goals) {
        const updatedMap = new Map(json.goals.map((g) => [g.id, g]));
        workspace.setGoals((prev) => prev.map((g) => updatedMap.get(g.id) ?? g));
        if (json.transactions && json.transactions.length > 0) {
          workspace.setTransactions((prev) => [...json.transactions!, ...prev]);
        }
        setSplitMessage(
          t("decisions.splitSuccess", {
            amount: formatCurrency(json.totalAllocated ?? "0", {
              currency,
              numberFormat,
              locale,
            }),
          })
        );
      } else {
        setSplitMessage(json.error ?? t("common.errorTitle"));
      }
    } finally {
      setApplyingSplit(false);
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
        <div>
          <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {t("decisions.goalsTitle")}
          </h1>
          <p className="mt-0.5 break-words text-sm text-muted-foreground">
            {t("decisions.goalsSubtitle")}
          </p>
        </div>

        {activeCelebration && (
          <LazyMilestoneCelebration
            milestone={activeCelebration}
            onDismiss={() => setActiveCelebration(null)}
          />
        )}

        {/* Emergency Fund Meter */}
        <WidgetCard
          title={t("decisions.emergencyTitle")}
          subtitle={t("decisions.emergencySubtitle")}
        >
          {!emergencyCoverage.hasEmergencyGoal ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border bg-muted/40 p-4">
              <div className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
                  <ShieldAlert className="size-5" aria-hidden="true" />
                </span>
                <p className="text-xs text-muted-foreground">
                  {t("decisions.emergencyCreateHint")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectSuggestion("emergency_fund")}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-primary hover:bg-muted"
              >
                {t("decisions.goalTypes.emergency_fund")}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-display text-xl font-bold text-foreground tabular-nums">
                  {emergencyCoverage.monthsCovered !== null
                    ? t("decisions.emergencyCoveredLabel", {
                        months: emergencyCoverage.monthsCovered.toFixed(1),
                      })
                    : formatCurrency(emergencyCoverage.emergencySavedDecimal, {
                        currency,
                        numberFormat,
                        locale,
                      })}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {emergencyCoverage.averageMonthlyExpenseMinor > BigInt(0)
                    ? t("decisions.emergencyAvgMonthlyLabel", {
                        amount: formatCurrency(
                          emergencyCoverage.averageMonthlyExpenseDecimal,
                          { currency, numberFormat, locale }
                        ),
                      })
                    : t("decisions.emergencyNoHistory")}
                </p>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(((emergencyCoverage.monthsCovered ?? 0) / 6) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}
        </WidgetCard>

        {/* Create Goal & Active Goals */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
          <div className="w-full min-w-0 md:col-span-1 lg:col-span-5">
            <WidgetCard title={t("decisions.addGoalTitle")}>
              <form onSubmit={handleCreateGoal} className="space-y-3.5">
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-foreground">
                    {t("decisions.goalSuggestions")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {GOAL_SUGGESTIONS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleSelectSuggestion(preset)}
                        className={cn(
                          "min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors",
                          goalType === preset
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-foreground hover:bg-muted"
                        )}
                      >
                        {t(`decisions.goalTypes.${preset}`)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="goal-name"
                    className="block text-xs font-semibold text-foreground"
                  >
                    {t("decisions.goalNameLabel")}
                  </label>
                  <input
                    id="goal-name"
                    type="text"
                    value={goalName}
                    onChange={(e) => setGoalName(e.target.value)}
                    placeholder={t("decisions.goalTypes.emergency_fund")}
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="goal-target"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.targetAmountLabel")}
                    </label>
                    <input
                      id="goal-target"
                      type="text"
                      inputMode="decimal"
                      value={targetAmount}
                      onChange={(e) => setTargetAmount(e.target.value)}
                      placeholder="50000"
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="goal-saved"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.savedAmountLabel")}
                    </label>
                    <input
                      id="goal-saved"
                      type="text"
                      inputMode="decimal"
                      value={savedAmount}
                      onChange={(e) => setSavedAmount(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="goal-date"
                    className="block text-xs font-semibold text-foreground"
                  >
                    {t("decisions.targetDateLabel")}
                  </label>
                  <input
                    id="goal-date"
                    type="date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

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

                {goalError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {goalError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingGoal}
                  className="btn-gold-gradient inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                >
                  <Target className="size-4" aria-hidden="true" />
                  <span>{t("decisions.saveGoalButton")}</span>
                </button>
              </form>
            </WidgetCard>
          </div>

          <div className="w-full min-w-0 md:col-span-1 lg:col-span-7">
            <WidgetCard title={t("decisions.goalsTitle")}>
              {activeGoals.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center">
                  <PiggyBank className="size-6 text-primary" aria-hidden="true" />
                  <p className="mt-2 max-w-xs text-xs text-muted-foreground">
                    {t("decisions.noGoalsBody")}
                  </p>
                </div>
              ) : (
                <ul className="space-y-4">
                  {activeGoals.map((goal) => {
                    const p = computeGoalProgress(goal, todayDate, currency);
                    return (
                      <li
                        key={goal.id}
                        className="rounded-2xl border border-border bg-background/60 p-3.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-semibold text-foreground">
                                {goal.name}
                              </span>
                              <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                                {t(`decisions.goalTypes.${goal.goal_type}`)}
                              </span>
                              {goal.household_id && (
                                <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                                  {t("decisions.sharedHouseholdBadge")}
                                </span>
                              )}
                              {p.isCompleted && (
                                <span className="rounded-full bg-income-muted px-2 py-0.5 text-[10px] font-semibold text-income">
                                  {t("decisions.goalCompletedBadge")}
                                </span>
                              )}
                              {p.isPastDue && (
                                <span className="rounded-full bg-warning-muted px-2 py-0.5 text-[10px] font-semibold text-warning">
                                  {t("decisions.goalPastDueBadge")}
                                </span>
                              )}
                            </div>

                            <p className="mt-1 font-mono text-xs text-muted-foreground tabular-nums">
                              {formatCurrency(p.savedDecimal, {
                                currency,
                                numberFormat,
                                locale,
                              })}{" "}
                              /{" "}
                              {formatCurrency(p.targetDecimal, {
                                currency,
                                numberFormat,
                                locale,
                              })}{" "}
                              ({p.progressPct}%)
                            </p>

                            <p className="mt-1 text-xs font-medium text-primary">
                              {p.monthlyNeededDecimal !== null
                                ? t("decisions.monthlyNeededLabel", {
                                    amount: formatCurrency(p.monthlyNeededDecimal, {
                                      currency,
                                      numberFormat,
                                      locale,
                                    }),
                                  })
                                : t("decisions.noTargetDateNote")}
                            </p>
                          </div>

                          {goal.user_id === userId && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteGoal(goal.id)}
                              aria-label={`${t("common.delete")} ${goal.name}`}
                              className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border text-muted-foreground hover:bg-muted hover:text-destructive"
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${p.progressPct}%` }}
                          />
                        </div>

                        {/* Inline Transfer to Goal (author only per household edit rule) */}
                        {goal.user_id === userId && (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={`${t("decisions.contributeLabel")} ${goal.name}`}
                              value={contribInputs[goal.id] ?? ""}
                              onChange={(e) =>
                                setContribInputs((prev) => ({
                                  ...prev,
                                  [goal.id]: e.target.value,
                                }))
                              }
                              placeholder={t("decisions.contributeAmountPlaceholder")}
                              className="min-h-11 w-32 flex-1 rounded-xl border border-input bg-background px-3 font-mono text-xs text-foreground sm:flex-initial"
                            />
                            <button
                              type="button"
                              onClick={() => void handleContribute(goal.id)}
                              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-accent-foreground hover:opacity-90"
                            >
                              <ArrowRightLeft className="size-3.5" aria-hidden="true" />
                              <span>{t("decisions.contributeButton")}</span>
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </WidgetCard>
          </div>
        </div>

        {/* Month-end Leftover Split */}
        <section id="leftover">
          <WidgetCard
            title={t("decisions.leftoverTitle")}
            subtitle={t("decisions.leftoverSubtitle")}
            headerRight={
              activeGoals.length > 0 ? (
                <button
                  type="button"
                  onClick={handleEqualSplit}
                  className="min-h-11 shrink-0 cursor-pointer rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  {t("decisions.equalSplitButton")}
                </button>
              ) : null
            }
          >
            {activeGoals.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("decisions.noGoalsBody")}
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-background/60 p-3.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t("decisions.leftoverAvailableLabel")}
                  </span>
                  <span className="font-display text-lg font-bold text-foreground tabular-nums">
                    {formatCurrency(
                      minorToDecimalString(leftoverInfo.availableMinor, currency),
                      { currency, numberFormat, locale }
                    )}
                  </span>
                </div>

                {leftoverInfo.availableMinor <= BigInt(0) ? (
                  <p className="text-xs text-muted-foreground">
                    {t("decisions.leftoverNoneBody")}
                  </p>
                ) : (
                  <>
                    <div
                      data-testid="recommended-leftover-banner"
                      className="flex items-center gap-2 rounded-xl border border-primary/40 bg-accent/65 px-3 py-2 text-xs text-accent-foreground"
                    >
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
                        <Sparkles className="size-3" aria-hidden="true" />
                        {t("decisions.recommendedBadge")}
                      </span>
                      <span>{t("decisions.recommendedSplitHint")}</span>
                    </div>

                    <ul className="space-y-2.5">
                      {splitPreview.allocations.map((alloc) => {
                        const isRecommended =
                          alloc.goalId === recommendedLeftoverGoalId;
                        return (
                          <li
                            key={alloc.goalId}
                            data-recommended={isRecommended ? "true" : "false"}
                            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
                              isRecommended
                                ? "border-primary/50 bg-accent/55 ring-1 ring-primary/35"
                                : "border-border bg-background/50"
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <span className="truncate text-xs font-semibold text-foreground">
                                {alloc.goalName}
                              </span>
                              {isRecommended && (
                                <span
                                  data-testid="recommended-goal-split-badge"
                                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground"
                                >
                                  <Sparkles className="size-2.5" aria-hidden="true" />
                                  {t("decisions.recommendedBadge")}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="0.5"
                                aria-label={`${alloc.goalName} %`}
                                value={effectiveSplitPcts[alloc.goalId] ?? 0}
                                onChange={(e) =>
                                  setSplitPcts((prev) => ({
                                    ...prev,
                                    [alloc.goalId]: Number(e.target.value) || 0,
                                  }))
                                }
                                className="min-h-11 w-20 rounded-xl border border-input bg-background px-2.5 text-right font-mono text-xs text-foreground"
                              />
                              <span className="text-xs text-muted-foreground">%</span>
                              <span className="w-24 text-right font-mono text-xs font-semibold text-primary tabular-nums">
                                {formatCurrency(alloc.amountDecimal, {
                                  currency,
                                  numberFormat,
                                  locale,
                                })}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-muted-foreground">
                        {t("decisions.splitTotalLabel", {
                          pct: splitPreview.totalPercentage,
                        })}
                      </span>
                      <button
                        type="button"
                        disabled={
                          applyingSplit || splitPreview.totalAllocatedMinor <= BigInt(0)
                        }
                        onClick={() => void handleApplySplit()}
                        className="btn-brand-primary inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                      >
                        <Sparkles className="size-4" aria-hidden="true" />
                        <span>{t("decisions.applySplitButton")}</span>
                      </button>
                    </div>
                  </>
                )}

                {splitMessage && (
                  <p className="text-xs font-semibold text-primary">{splitMessage}</p>
                )}
              </div>
            )}
          </WidgetCard>
        </section>
      </div>
    </AppShell>
  );
}
