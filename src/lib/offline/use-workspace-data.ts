"use client";

import * as React from "react";
import {
  getLocalDb,
  type LocalCategory,
  type LocalDailyLog,
  type LocalSettings,
  type LocalShortcut,
  type LocalTransaction,
} from "@/lib/offline/db";
import { syncPaletteFromServer } from "@/lib/offline/palette-sync";
import type { RecurringRuleRow } from "@/lib/recurring/processor";

export interface WorkspaceSnapshot {
  loading: boolean;
  error: boolean;
  settings: LocalSettings | null;
  categories: LocalCategory[];
  shortcuts: LocalShortcut[];
  transactions: LocalTransaction[];
  dailyLogs: LocalDailyLog[];
  recurringRules: RecurringRuleRow[];
  reload: () => Promise<void>;
  setCategories: React.Dispatch<React.SetStateAction<LocalCategory[]>>;
  setShortcuts: React.Dispatch<React.SetStateAction<LocalShortcut[]>>;
  setTransactions: React.Dispatch<React.SetStateAction<LocalTransaction[]>>;
  setDailyLogs: React.Dispatch<React.SetStateAction<LocalDailyLog[]>>;
  setRecurringRules: React.Dispatch<React.SetStateAction<RecurringRuleRow[]>>;
  setSettings: React.Dispatch<React.SetStateAction<LocalSettings | null>>;
}

export function useWorkspaceData(
  userId: string | null,
  initialSettings?: LocalSettings | null
): WorkspaceSnapshot {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);
  const [settings, setSettings] = React.useState<LocalSettings | null>(
    initialSettings ?? null
  );
  const [categories, setCategories] = React.useState<LocalCategory[]>([]);
  const [shortcuts, setShortcuts] = React.useState<LocalShortcut[]>([]);
  const [transactions, setTransactions] = React.useState<LocalTransaction[]>([]);
  const [dailyLogs, setDailyLogs] = React.useState<LocalDailyLog[]>([]);
  const [recurringRules, setRecurringRules] = React.useState<RecurringRuleRow[]>([]);

  const loadFromDexie = React.useCallback(async (uid: string) => {
    const db = getLocalDb();
    const [s, cats, scs, txs, dls] = await Promise.all([
      db.settings.get(uid),
      db.categories.where("user_id").equals(uid).sortBy("sort_order"),
      db.shortcuts
        .where("user_id")
        .equals(uid)
        .filter((r) => !r.deleted_at)
        .toArray(),
      db.transactions
        .where("user_id")
        .equals(uid)
        .filter((r) => !r.deleted_at)
        .toArray(),
      db.dailyLogs.where("user_id").equals(uid).toArray(),
    ]);

    if (s) {
      setSettings({
        ...s,
        palette: s.palette === "gold" ? "gold" : "green",
      });
    }
    if (cats.length > 0) setCategories(cats);
    setShortcuts(scs);
    txs.sort((a, b) =>
      b.tx_date === a.tx_date
        ? b.tx_at.localeCompare(a.tx_at)
        : b.tx_date.localeCompare(a.tx_date)
    );
    setTransactions(txs);
    setDailyLogs(dls);
    return txs.length > 0 || cats.length > 0;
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
      };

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
        [db.settings, db.categories, db.shortcuts, db.transactions, db.dailyLogs],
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

          // Preserve pending offline transactions & daily logs while merging server state
          const serverTxMap = new Map(data.transactions.map((t) => [t.id, t]));
          const localTx = await db.transactions
            .where("user_id")
            .equals(userId)
            .toArray();
          for (const lt of localTx) {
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
        }
      );

      setRecurringRules(data.recurringRules);
      await loadFromDexie(userId);
    } catch {
      if (!hasLocal) {
        setError(true);
      }
    } finally {
      setLoading(false);
    }
  }, [userId, loadFromDexie]);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      void reload();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  return {
    loading,
    error,
    settings,
    categories,
    shortcuts,
    transactions,
    dailyLogs,
    recurringRules,
    reload,
    setCategories,
    setShortcuts,
    setTransactions,
    setDailyLogs,
    setRecurringRules,
    setSettings,
  };
}
