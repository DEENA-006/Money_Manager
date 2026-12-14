import {
  getLocalDb,
  type LocalDailyLog,
  type LocalOutboxItem,
  type LocalTransaction,
} from "@/lib/offline/db";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import { localDateTimeToUtcIso } from "@/lib/datetime/timezone";
import { invalidateReportCache } from "@/lib/reports/reports";

export type SyncStatus = "synced" | "pending" | "error";

export const OUTBOX_PENDING_HINT_KEY = "mm_outbox_pending";

function setOutboxPendingHint(hasPending: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (hasPending) {
      window.localStorage.setItem(OUTBOX_PENDING_HINT_KEY, "1");
    } else {
      window.localStorage.removeItem(OUTBOX_PENDING_HINT_KEY);
    }
  } catch {
    // Storage quota or private mode
  }
}

export function normalizeDuplicateItem(item?: string | null): string {
  return (item ?? "").trim().toLowerCase();
}

export function findLocalDuplicateTransaction(
  existing: LocalTransaction[],
  candidate: {
    tx_date: string;
    amount: string;
    currency: string;
    item?: string | null;
    excludeId?: string;
  }
): LocalTransaction | null {
  const targetMinor = parseDecimalMoneyToMinor(candidate.amount, candidate.currency);
  const targetItem = normalizeDuplicateItem(candidate.item);

  for (const row of existing) {
    if (row.deleted_at) continue;
    if (candidate.excludeId && row.id === candidate.excludeId) continue;
    if (row.tx_date !== candidate.tx_date) continue;

    try {
      const rowMinor = parseDecimalMoneyToMinor(row.amount, row.currency);
      if (rowMinor === targetMinor && normalizeDuplicateItem(row.item) === targetItem) {
        return row;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export interface CreateTxOfflineInput {
  user_id: string;
  household_id?: string | null;
  category_id?: string | null;
  goal_id?: string | null;
  type: "income" | "expense" | "goal_transfer";
  amount: string;
  currency: string;
  timezone: string;
  item?: string | null;
  note?: string | null;
  tx_date: string;
  need_want?: "need" | "want" | null;
  is_private?: boolean;
  source?: "manual" | "voice" | "import" | "recurring";
  confirm_duplicate?: boolean;
}

export type SaveTxResult =
  | { ok: true; transaction: LocalTransaction; queuedOffline: boolean }
  | {
      ok: false;
      duplicate: { id: string; tx_date: string; amount: string; item: string | null };
    }
  | { ok: false; error: string };

export async function saveTransactionOfflineFirst(
  input: CreateTxOfflineInput
): Promise<SaveTxResult> {
  const db = getLocalDb();
  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();
  const clientTxId = id;
  const txAt = localDateTimeToUtcIso(input.tx_date, "12:00", input.timezone);

  const localTx: LocalTransaction = {
    id,
    user_id: input.user_id,
    household_id: input.household_id ?? null,
    category_id: input.category_id ?? null,
    goal_id: input.goal_id ?? null,
    type: input.type,
    amount: input.amount,
    currency: input.currency,
    item: input.item?.trim() ? input.item.trim() : null,
    note: input.note?.trim() ? input.note.trim() : null,
    tx_date: input.tx_date,
    tx_at: txAt,
    need_want: input.type === "expense" ? (input.need_want ?? null) : null,
    is_private: Boolean(input.is_private),
    source: input.source ?? "manual",
    client_tx_id: clientTxId,
    recurring_rule_id: null,
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
  };

  if (!input.confirm_duplicate) {
    const sameDayRows = await db.transactions
      .where("[user_id+tx_date]")
      .equals([input.user_id, input.tx_date])
      .toArray();
    const dup = findLocalDuplicateTransaction(sameDayRows, {
      tx_date: input.tx_date,
      amount: input.amount,
      currency: input.currency,
      item: localTx.item,
    });
    if (dup) {
      return {
        ok: false,
        duplicate: {
          id: dup.id,
          tx_date: dup.tx_date,
          amount: dup.amount,
          item: dup.item,
        },
      };
    }
  }

  const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
  if (isOnline) {
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: localTx.id,
          client_tx_id: localTx.client_tx_id,
          household_id: localTx.household_id,
          category_id: localTx.category_id,
          type: localTx.type,
          amount: localTx.amount,
          currency: localTx.currency,
          item: localTx.item,
          note: localTx.note,
          tx_date: localTx.tx_date,
          tx_at: localTx.tx_at,
          need_want: localTx.need_want,
          is_private: localTx.is_private,
          source: localTx.source,
          confirm_duplicate: Boolean(input.confirm_duplicate),
          updated_at: localTx.updated_at,
        }),
      });

      if (res.status === 409) {
        const body = (await res.json()) as {
          duplicate?: {
            id: string;
            tx_date: string;
            amount: string;
            item: string | null;
          };
        };
        if (body.duplicate) {
          return { ok: false, duplicate: body.duplicate };
        }
      }

      if (res.ok) {
        const body = (await res.json()) as { transaction: LocalTransaction };
        await db.transactions.put(body.transaction);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("mm:notifications-refresh"));
          window.dispatchEvent(new Event("mm:alerts-refresh"));
          invalidateReportCache(input.user_id);
        }
        return { ok: true, transaction: body.transaction, queuedOffline: false };
      }

      if (res.status >= 400 && res.status < 500) {
        return { ok: false, error: "validation_failed" };
      }
    } catch {
      // Network failure falls through to offline Dexie outbox queue
    }
  }

  await db.transaction("rw", db.transactions, db.outbox, async () => {
    await db.transactions.put(localTx);
    await db.outbox.add({
      user_id: input.user_id,
      entity: "transaction",
      op: "upsert",
      record_id: localTx.id,
      client_tx_id: localTx.client_tx_id,
      client_updated_at: localTx.updated_at,
      payload: {
        id: localTx.id,
        client_tx_id: localTx.client_tx_id,
        household_id: localTx.household_id,
        category_id: localTx.category_id,
        type: localTx.type,
        amount: localTx.amount,
        currency: localTx.currency,
        item: localTx.item,
        note: localTx.note,
        tx_date: localTx.tx_date,
        tx_at: localTx.tx_at,
        need_want: localTx.need_want,
        is_private: localTx.is_private,
        source: localTx.source,
        deleted_at: null,
      },
      attempts: 0,
      last_error: null,
    });
  });

  invalidateReportCache(input.user_id);
  setOutboxPendingHint(true);
  return { ok: true, transaction: localTx, queuedOffline: true };
}

export async function updateOrDeleteTransactionOfflineFirst(
  userId: string,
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
      | "tx_at"
      | "need_want"
      | "is_private"
      | "deleted_at"
    >
  >
): Promise<{ transaction: LocalTransaction; queuedOffline: boolean }> {
  const db = getLocalDb();
  const nowIso = new Date().toISOString();
  const updated: LocalTransaction = {
    ...tx,
    ...patch,
    updated_at: nowIso,
  };

  const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
  if (isOnline) {
    try {
      const res = await fetch(`/api/transactions/${tx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: updated.type,
          amount: updated.amount,
          category_id: updated.category_id,
          item: updated.item,
          note: updated.note,
          tx_date: updated.tx_date,
          tx_at: updated.tx_at,
          need_want: updated.need_want,
          is_private: updated.is_private,
          deleted_at: updated.deleted_at,
          updated_at: updated.updated_at,
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as { transaction: LocalTransaction };
        await db.transactions.put(body.transaction);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("mm:notifications-refresh"));
          window.dispatchEvent(new Event("mm:alerts-refresh"));
          invalidateReportCache(userId);
        }
        return { transaction: body.transaction, queuedOffline: false };
      }
    } catch {
      // Offline fallback below
    }
  }

  await db.transaction("rw", db.transactions, db.outbox, async () => {
    await db.transactions.put(updated);
    await db.outbox.add({
      user_id: userId,
      entity: "transaction",
      op: updated.deleted_at ? "delete" : "upsert",
      record_id: updated.id,
      client_tx_id: updated.client_tx_id,
      client_updated_at: updated.updated_at,
      payload: {
        id: updated.id,
        client_tx_id: updated.client_tx_id,
        household_id: updated.household_id,
        category_id: updated.category_id,
        type: updated.type,
        amount: updated.amount,
        currency: updated.currency,
        item: updated.item,
        note: updated.note,
        tx_date: updated.tx_date,
        tx_at: updated.tx_at,
        need_want: updated.need_want,
        is_private: updated.is_private,
        source: updated.source,
        deleted_at: updated.deleted_at,
      },
      attempts: 0,
      last_error: null,
    });
  });

  invalidateReportCache(userId);
  setOutboxPendingHint(true);
  return { transaction: updated, queuedOffline: true };
}

export async function toggleNoSpendingDayOfflineFirst(
  userId: string,
  logDate: string,
  enable: boolean
): Promise<{ queuedOffline: boolean }> {
  const db = getLocalDb();
  const nowIso = new Date().toISOString();
  const id = `${userId}:${logDate}`;

  const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
  if (isOnline) {
    try {
      const res = await fetch("/api/daily-logs", {
        method: enable ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ log_date: logDate, status: "no_spending" }),
      });
      if (res.ok) {
        if (enable) {
          const body = (await res.json()) as { dailyLog: LocalDailyLog };
          await db.dailyLogs.put(body.dailyLog);
        } else {
          await db.dailyLogs
            .where("[user_id+log_date]")
            .equals([userId, logDate])
            .delete();
        }
        return { queuedOffline: false };
      }
    } catch {
      // Queue offline below
    }
  }

  await db.transaction("rw", db.dailyLogs, db.outbox, async () => {
    if (enable) {
      await db.dailyLogs.put({
        id,
        user_id: userId,
        log_date: logDate,
        status: "no_spending",
        updated_at: nowIso,
      });
    } else {
      await db.dailyLogs.where("[user_id+log_date]").equals([userId, logDate]).delete();
    }

    await db.outbox.add({
      user_id: userId,
      entity: "daily_log",
      op: enable ? "upsert" : "delete",
      record_id: logDate,
      client_updated_at: nowIso,
      payload: { log_date: logDate, status: "no_spending" },
      attempts: 0,
      last_error: null,
    });
  });

  setOutboxPendingHint(true);
  return { queuedOffline: true };
}

export async function flushOutboxForUser(userId: string): Promise<{
  status: SyncStatus;
  pendingCount: number;
}> {
  const db = getLocalDb();
  const items = await db.outbox.where("user_id").equals(userId).sortBy("seq");
  if (items.length === 0) {
    setOutboxPendingHint(false);
    return { status: "synced", pendingCount: 0 };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { status: "pending", pendingCount: items.length };
  }

  // Collapse sequential outbox operations per entity/record_id to keep latest update
  const latestMap = new Map<string, LocalOutboxItem>();
  for (const item of items) {
    latestMap.set(`${item.entity}:${item.record_id}`, item);
  }
  const batch = [...latestMap.values()].slice(0, 100);

  try {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        operations: batch.map((op) => ({
          seq: op.seq,
          entity: op.entity,
          op: op.op,
          record_id: op.record_id,
          client_tx_id: op.client_tx_id,
          client_updated_at: op.client_updated_at,
          payload: op.payload,
        })),
      }),
    });

    if (!res.ok) {
      for (const item of items) {
        if (item.seq !== undefined) {
          await db.outbox.update(item.seq, {
            attempts: item.attempts + 1,
            last_error: "sync_failed",
          });
        }
      }
      return { status: "error", pendingCount: items.length };
    }

    const body = (await res.json()) as {
      appliedTransactions?: LocalTransaction[];
      syncedRecordKeys?: string[];
    };

    const syncedSeqs = items
      .filter((item) =>
        body.syncedRecordKeys?.includes(`${item.entity}:${item.record_id}`)
      )
      .map((item) => item.seq)
      .filter((seq): seq is number => seq !== undefined);

    await db.transaction("rw", db.transactions, db.outbox, async () => {
      if (syncedSeqs.length > 0) {
        await db.outbox.bulkDelete(syncedSeqs);
      }
      if (body.appliedTransactions && body.appliedTransactions.length > 0) {
        await db.transactions.bulkPut(body.appliedTransactions);
      }
    });

    const remaining = await db.outbox.where("user_id").equals(userId).count();
    setOutboxPendingHint(remaining > 0);
    if (
      typeof window !== "undefined" &&
      body.appliedTransactions &&
      body.appliedTransactions.length > 0
    ) {
      window.dispatchEvent(new Event("mm:notifications-refresh"));
      window.dispatchEvent(new Event("mm:alerts-refresh"));
      invalidateReportCache(userId);
    }
    return {
      status: remaining === 0 ? "synced" : "pending",
      pendingCount: remaining,
    };
  } catch {
    return { status: "pending", pendingCount: items.length };
  }
}
