"use client";

import * as React from "react";
import { getLocalDb } from "@/lib/offline/db";
import { flushPendingPaletteForUser } from "@/lib/offline/palette-sync";
import { flushOutboxForUser, type SyncStatus } from "@/lib/offline/sync";

interface SyncContextValue {
  status: SyncStatus;
  pendingCount: number;
  isOnline: boolean;
  refreshSyncState: () => Promise<void>;
  syncNow: () => Promise<void>;
}

const SyncContext = React.createContext<SyncContextValue>({
  status: "synced",
  pendingCount: 0,
  isOnline: true,
  refreshSyncState: async () => {},
  syncNow: async () => {},
});

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function SyncProvider({
  children,
  userId,
}: {
  children: React.ReactNode;
  userId: string | null;
}) {
  const [status, setStatus] = React.useState<SyncStatus>("synced");
  const [pendingCount, setPendingCount] = React.useState(0);

  const isOnline = React.useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true
  );

  const refreshSyncState = React.useCallback(async () => {
    if (!userId) {
      await Promise.resolve();
      setPendingCount(0);
      setStatus("synced");
      return;
    }
    const db = getLocalDb();
    const pending = await db.outbox.where("user_id").equals(userId).toArray();
    setPendingCount(pending.length);
    if (pending.length === 0) {
      setStatus("synced");
    } else if (pending.some((item) => item.last_error)) {
      setStatus("error");
    } else {
      setStatus("pending");
    }
  }, [userId]);

  const syncNow = React.useCallback(async () => {
    if (!userId) return;
    const [result] = await Promise.all([
      flushOutboxForUser(userId),
      flushPendingPaletteForUser(userId),
    ]);
    setStatus(result.status);
    setPendingCount(result.pendingCount);
  }, [userId]);

  React.useEffect(() => {
    let active = true;
    const run = async () => {
      if (!userId) {
        await Promise.resolve();
        if (!active) return;
        setPendingCount(0);
        setStatus("synced");
        return;
      }
      const db = getLocalDb();
      const pending = await db.outbox.where("user_id").equals(userId).toArray();
      if (!active) return;
      setPendingCount(pending.length);
      if (pending.length === 0) {
        setStatus("synced");
      } else if (pending.some((item) => item.last_error)) {
        setStatus("error");
      } else {
        setStatus("pending");
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [userId]);

  React.useEffect(() => {
    if (!userId || !isOnline) return;
    let active = true;
    const run = async () => {
      const [result] = await Promise.all([
        flushOutboxForUser(userId),
        flushPendingPaletteForUser(userId),
      ]);
      if (!active) return;
      setStatus(result.status);
      setPendingCount(result.pendingCount);
    };
    void run();
    return () => {
      active = false;
    };
  }, [userId, isOnline]);

  const value = React.useMemo(
    () => ({
      status,
      pendingCount,
      isOnline,
      refreshSyncState,
      syncNow,
    }),
    [status, pendingCount, isOnline, refreshSyncState, syncNow]
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync() {
  return React.useContext(SyncContext);
}
