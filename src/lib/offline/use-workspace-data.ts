"use client";

import * as React from "react";
import type {
  LocalCategory,
  LocalDailyLog,
  LocalSettings,
  LocalShortcut,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import type { HouseholdMemberSummary } from "@/lib/household/context";
import type { RecurringRuleRow } from "@/lib/recurring/processor";
import type {
  BillDueRecord,
  BudgetRecord,
  LoanRecord,
  Phase4WorkspaceBundle,
  PlannedExpenseRecord,
  SavingsGoalRecord,
  UnusualAlertRecord,
} from "@/lib/decisions/types";

export interface WorkspaceSnapshot {
  loading: boolean;
  error: boolean;
  settings: LocalSettings | null;
  categories: LocalCategory[];
  shortcuts: LocalShortcut[];
  transactions: LocalTransaction[];
  dailyLogs: LocalDailyLog[];
  recurringRules: RecurringRuleRow[];
  summaries: LocalSummaryCache | null;
  budgets: BudgetRecord[];
  goals: SavingsGoalRecord[];
  plannedExpenses: PlannedExpenseRecord[];
  loans: LoanRecord[];
  billsDues: BillDueRecord[];
  unusualAlerts: UnusualAlertRecord[];
  householdMembers: HouseholdMemberSummary[];
  pendingTransactionCount: number;
  reload: () => Promise<void>;
  setCategories: React.Dispatch<React.SetStateAction<LocalCategory[]>>;
  setShortcuts: React.Dispatch<React.SetStateAction<LocalShortcut[]>>;
  setTransactions: React.Dispatch<React.SetStateAction<LocalTransaction[]>>;
  setDailyLogs: React.Dispatch<React.SetStateAction<LocalDailyLog[]>>;
  setRecurringRules: React.Dispatch<React.SetStateAction<RecurringRuleRow[]>>;
  setSettings: React.Dispatch<React.SetStateAction<LocalSettings | null>>;
  setSummaries: React.Dispatch<React.SetStateAction<LocalSummaryCache | null>>;
  setBudgets: React.Dispatch<React.SetStateAction<BudgetRecord[]>>;
  setGoals: React.Dispatch<React.SetStateAction<SavingsGoalRecord[]>>;
  setPlannedExpenses: React.Dispatch<React.SetStateAction<PlannedExpenseRecord[]>>;
  setLoans: React.Dispatch<React.SetStateAction<LoanRecord[]>>;
  setBillsDues: React.Dispatch<React.SetStateAction<BillDueRecord[]>>;
  setUnusualAlerts: React.Dispatch<React.SetStateAction<UnusualAlertRecord[]>>;
}

export function useWorkspaceData(
  userId: string | null,
  initialSettings?: LocalSettings | null,
  initialSummaries?: LocalSummaryCache | null,
  initialDecisions?: Phase4WorkspaceBundle | null,
  initialWorkspace?: {
    categories?: LocalCategory[];
    shortcuts?: LocalShortcut[];
    transactions?: LocalTransaction[];
    dailyLogs?: LocalDailyLog[];
    deferSync?: boolean;
  }
): WorkspaceSnapshot {
  const hasInitialCore = Boolean(
    initialWorkspace?.categories && initialWorkspace.categories.length > 0
  );
  const shouldDeferInitialSync = Boolean(hasInitialCore && initialWorkspace?.deferSync);
  const [loading, setLoading] = React.useState(!hasInitialCore);
  const [error, setError] = React.useState(false);
  const [settings, setSettings] = React.useState<LocalSettings | null>(
    initialSettings ?? null
  );
  const [categories, setCategories] = React.useState<LocalCategory[]>(
    initialWorkspace?.categories ?? []
  );
  const [shortcuts, setShortcuts] = React.useState<LocalShortcut[]>(
    initialWorkspace?.shortcuts ?? []
  );
  const [transactions, setTransactions] = React.useState<LocalTransaction[]>(
    initialWorkspace?.transactions ?? []
  );
  const [dailyLogs, setDailyLogs] = React.useState<LocalDailyLog[]>(
    initialWorkspace?.dailyLogs ?? []
  );
  const [recurringRules, setRecurringRules] = React.useState<RecurringRuleRow[]>([]);
  const [summaries, setSummaries] = React.useState<LocalSummaryCache | null>(
    initialSummaries ?? null
  );
  const [budgets, setBudgets] = React.useState<BudgetRecord[]>(
    initialDecisions?.budgets ?? []
  );
  const [goals, setGoals] = React.useState<SavingsGoalRecord[]>(
    initialDecisions?.goals ?? []
  );
  const [plannedExpenses, setPlannedExpenses] = React.useState<PlannedExpenseRecord[]>(
    initialDecisions?.plannedExpenses ?? []
  );
  const [loans, setLoans] = React.useState<LoanRecord[]>(initialDecisions?.loans ?? []);
  const [billsDues, setBillsDues] = React.useState<BillDueRecord[]>(
    initialDecisions?.billsDues ?? []
  );
  const [unusualAlerts, setUnusualAlerts] = React.useState<UnusualAlertRecord[]>(
    initialDecisions?.unusualAlerts ?? []
  );
  const [householdMembers, setHouseholdMembers] = React.useState<
    HouseholdMemberSummary[]
  >([]);
  const [pendingTransactionCount, setPendingTransactionCount] = React.useState(0);

  const loadFromDexie = React.useCallback(async (uid: string) => {
    const { getLocalDb } = await import("@/lib/offline/db");
    const db = getLocalDb();
    const s = await db.settings.get(uid);
    const activeHouseholdId = s?.active_household_id ?? null;
    const [
      cats,
      scs,
      txs,
      dls,
      cachedSummary,
      pendingTxOutbox,
      localBudgets,
      localGoals,
      localPlanned,
      localLoans,
      localBills,
    ] = await Promise.all([
      db.categories.where("user_id").equals(uid).sortBy("sort_order"),
      db.shortcuts
        .where("user_id")
        .equals(uid)
        .filter((r) => !r.deleted_at)
        .toArray(),
      db.transactions
        .filter(
          (r) =>
            !r.deleted_at &&
            (r.user_id === uid ||
              (activeHouseholdId !== null &&
                r.household_id === activeHouseholdId &&
                !r.is_private))
        )
        .toArray(),
      db.dailyLogs.where("user_id").equals(uid).toArray(),
      db.summaryCache.get(uid),
      db.outbox
        .where("user_id")
        .equals(uid)
        .filter((o) => o.entity === "transaction")
        .count(),
      db.budgets.where("user_id").equals(uid).toArray(),
      db.goals.where("user_id").equals(uid).toArray(),
      db.plannedExpenses.where("user_id").equals(uid).toArray(),
      db.loans.where("user_id").equals(uid).toArray(),
      db.billsDues.where("user_id").equals(uid).toArray(),
    ]);

    if (s) {
      setSettings({
        ...s,
        palette: s.palette === "gold" ? "gold" : "green",
      });
    }
    if (cats.length > 0) setCategories(cats);
    if (scs.length > 0 || cats.length > 0) setShortcuts(scs);
    txs.sort((a, b) =>
      b.tx_date === a.tx_date
        ? b.tx_at.localeCompare(a.tx_at)
        : b.tx_date.localeCompare(a.tx_date)
    );
    if (txs.length > 0 || cats.length > 0) setTransactions(txs);
    setDailyLogs(dls);
    if (cachedSummary) {
      setSummaries(cachedSummary);
    }
    if (localBudgets.length > 0) setBudgets(localBudgets);
    if (localGoals.length > 0) setGoals(localGoals);
    if (localPlanned.length > 0) setPlannedExpenses(localPlanned);
    if (localLoans.length > 0) setLoans(localLoans);
    if (localBills.length > 0) setBillsDues(localBills);
    setPendingTransactionCount(pendingTxOutbox);
    return txs.length > 0 || cats.length > 0 || Boolean(cachedSummary);
  }, []);

  const reload = React.useCallback(async () => {
    if (!userId) {
      await Promise.resolve();
      setLoading(false);
      return;
    }

    const hasLocal = await loadFromDexie(userId);
    setError(false);
    if (hasLocal) {
      setLoading(false);
    }

    const online = typeof navigator !== "undefined" ? navigator.onLine : true;
    if (!online) {
      setLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      if (!res.ok) {
        if (!hasLocal) setError(true);
        setLoading(false);
        return;
      }

      const data = (await res.json()) as {
        settings: LocalSettings | null;
        categories: LocalCategory[];
        shortcuts: LocalShortcut[];
        transactions: LocalTransaction[];
        dailyLogs: LocalDailyLog[];
        recurringRules: RecurringRuleRow[];
        summaries: LocalSummaryCache | null;
        budgets?: BudgetRecord[];
        goals?: SavingsGoalRecord[];
        plannedExpenses?: PlannedExpenseRecord[];
        loans?: LoanRecord[];
        billsDues?: BillDueRecord[];
        unusualAlerts?: UnusualAlertRecord[];
        householdMembers?: HouseholdMemberSummary[];
      };

      const [{ getLocalDb }, { syncPaletteFromServer }] = await Promise.all([
        import("@/lib/offline/db"),
        import("@/lib/offline/palette-sync"),
      ]);
      const db = getLocalDb();
      const pendingOutbox = await db.outbox.where("user_id").equals(userId).toArray();
      const pendingTxIds = new Set(
        pendingOutbox.filter((o) => o.entity === "transaction").map((o) => o.record_id)
      );
      const pendingLogDates = new Set(
        pendingOutbox.filter((o) => o.entity === "daily_log").map((o) => o.record_id)
      );

      await db.transaction(
        "rw",
        [
          db.settings,
          db.categories,
          db.shortcuts,
          db.transactions,
          db.dailyLogs,
          db.summaryCache,
          db.budgets,
          db.goals,
          db.plannedExpenses,
          db.loans,
          db.billsDues,
        ],
        async () => {
          if (data.settings) {
            await db.settings.put({
              ...data.settings,
              palette: data.settings.palette === "gold" ? "gold" : "green",
            });
            syncPaletteFromServer(data.settings.palette);
          }
          await db.categories.where("user_id").equals(userId).delete();
          if (data.categories.length > 0) {
            await db.categories.bulkPut(data.categories);
          }
          await db.shortcuts.where("user_id").equals(userId).delete();
          if (data.shortcuts.length > 0) {
            await db.shortcuts.bulkPut(data.shortcuts);
          }

          // Preserve pending offline transactions & daily logs while purging stale removed-household cache
          const serverTxMap = new Map(data.transactions.map((t) => [t.id, t]));
          const allCachedTx = await db.transactions.toArray();
          for (const lt of allCachedTx) {
            if (!pendingTxIds.has(lt.id) && !serverTxMap.has(lt.id)) {
              await db.transactions.delete(lt.id);
            }
          }
          const toPutTx = data.transactions.filter((t) => !pendingTxIds.has(t.id));
          if (toPutTx.length > 0) {
            await db.transactions.bulkPut(toPutTx);
          }

          const localLogs = await db.dailyLogs
            .where("user_id")
            .equals(userId)
            .toArray();
          for (const ll of localLogs) {
            if (!pendingLogDates.has(ll.log_date)) {
              await db.dailyLogs.delete(ll.id);
            }
          }
          const toPutLogs = data.dailyLogs.filter(
            (dl) => !pendingLogDates.has(dl.log_date)
          );
          if (toPutLogs.length > 0) {
            await db.dailyLogs.bulkPut(toPutLogs);
          }
          if (data.summaries) {
            await db.summaryCache.put(data.summaries);
          }

          if (Array.isArray(data.budgets)) {
            await db.budgets.where("user_id").equals(userId).delete();
            if (data.budgets.length > 0) await db.budgets.bulkPut(data.budgets);
          }
          if (Array.isArray(data.goals)) {
            await db.goals.where("user_id").equals(userId).delete();
            if (data.goals.length > 0) await db.goals.bulkPut(data.goals);
          }
          if (Array.isArray(data.plannedExpenses)) {
            await db.plannedExpenses.where("user_id").equals(userId).delete();
            if (data.plannedExpenses.length > 0) {
              await db.plannedExpenses.bulkPut(data.plannedExpenses);
            }
          }
          if (Array.isArray(data.loans)) {
            await db.loans.where("user_id").equals(userId).delete();
            if (data.loans.length > 0) await db.loans.bulkPut(data.loans);
          }
          if (Array.isArray(data.billsDues)) {
            await db.billsDues.where("user_id").equals(userId).delete();
            if (data.billsDues.length > 0) await db.billsDues.bulkPut(data.billsDues);
          }
        }
      );

      if (data.settings) {
        setSettings({
          ...data.settings,
          palette: data.settings.palette === "gold" ? "gold" : "green",
        });
      }
      if (data.categories.length > 0) setCategories(data.categories);
      if (data.shortcuts.length > 0 || data.categories.length > 0) {
        setShortcuts(data.shortcuts);
      }
      if (data.transactions.length > 0 || pendingTxIds.size === 0) {
        setTransactions(data.transactions);
      }
      setDailyLogs(data.dailyLogs);
      if (data.summaries) {
        setSummaries(data.summaries);
      }
      if (Array.isArray(data.budgets)) setBudgets(data.budgets);
      if (Array.isArray(data.goals)) setGoals(data.goals);
      if (Array.isArray(data.plannedExpenses)) setPlannedExpenses(data.plannedExpenses);
      if (Array.isArray(data.loans)) setLoans(data.loans);
      if (Array.isArray(data.billsDues)) setBillsDues(data.billsDues);
      if (Array.isArray(data.unusualAlerts)) setUnusualAlerts(data.unusualAlerts);
      if (Array.isArray(data.householdMembers)) {
        setHouseholdMembers(data.householdMembers);
      }
      setRecurringRules(data.recurringRules);
      setPendingTransactionCount(pendingTxIds.size);
      void import("@/lib/reports/reports").then(({ invalidateReportCache }) =>
        invalidateReportCache(userId)
      );
    } catch {
      if (!hasLocal) {
        setError(true);
      }
    } finally {
      setLoading(false);
    }
  }, [userId, loadFromDexie]);

  React.useEffect(() => {
    let active = true;
    const online = typeof navigator !== "undefined" ? navigator.onLine : true;
    if (shouldDeferInitialSync && online) {
      const timer = window.setTimeout(() => {
        if (active) void reload();
      }, 8500);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }
    queueMicrotask(() => {
      if (active) void reload();
    });
    return () => {
      active = false;
    };
  }, [reload, shouldDeferInitialSync]);

  React.useEffect(() => {
    if (!userId || typeof window === "undefined") return;
    const onRefresh = () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      void fetch("/api/alerts/unusual", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((body: { alerts?: UnusualAlertRecord[] } | null) => {
          if (body && Array.isArray(body.alerts)) {
            setUnusualAlerts(body.alerts);
          }
        })
        .catch(() => {});
    };
    window.addEventListener("mm:alerts-refresh", onRefresh);
    return () => window.removeEventListener("mm:alerts-refresh", onRefresh);
  }, [userId]);

  return {
    loading,
    error,
    settings,
    categories,
    shortcuts,
    transactions,
    dailyLogs,
    recurringRules,
    summaries,
    budgets,
    goals,
    plannedExpenses,
    loans,
    billsDues,
    unusualAlerts,
    householdMembers,
    pendingTransactionCount,
    reload,
    setCategories,
    setShortcuts,
    setTransactions,
    setDailyLogs,
    setRecurringRules,
    setSettings,
    setSummaries,
    setBudgets,
    setGoals,
    setPlannedExpenses,
    setLoans,
    setBillsDues,
    setUnusualAlerts,
  };
}
