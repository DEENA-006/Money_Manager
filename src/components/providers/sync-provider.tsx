"use client";

import * as React from "react";
import type { SyncStatus } from "@/lib/offline/sync";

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
    const { getLocalDb } = await import("@/lib/offline/db");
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
    const [{ flushOutboxForUser }, { flushPendingPaletteForUser }] = await Promise.all([
      import("@/lib/offline/sync"),
      import("@/lib/offline/palette-sync"),
    ]);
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
      const { getLocalDb } = await import("@/lib/offline/db");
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
    const hasHints = () => {
      if (typeof window === "undefined") return false;
      try {
        return (
          !navigator.onLine ||
          window.localStorage.getItem("mm_outbox_pending") === "1" ||
          Boolean(window.localStorage.getItem("mm_palette_pending"))
        );
      } catch {
        return false;
      }
    };
    const timer = window.setTimeout(() => void run(), hasHints() ? 80 : 5200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [userId]);

  React.useEffect(() => {
    if (!userId || !isOnline) return;
    let active = true;
    const hasSyncHints = () => {
      if (typeof window === "undefined") return false;
      try {
        return (
          window.localStorage.getItem("mm_outbox_pending") === "1" ||
          Boolean(window.localStorage.getItem("mm_palette_pending"))
        );
      } catch {
        return false;
      }
    };
    const run = async () => {
      const [{ flushOutboxForUser }, { flushPendingPaletteForUser }] =
        await Promise.all([
          import("@/lib/offline/sync"),
          import("@/lib/offline/palette-sync"),
        ]);
      const [result] = await Promise.all([
        flushOutboxForUser(userId),
        flushPendingPaletteForUser(userId),
      ]);
      if (!active) return;
      setStatus(result.status);
      setPendingCount(result.pendingCount);
    };
    const timer = window.setTimeout(() => void run(), hasSyncHints() ? 100 : 5200);
    return () => {
      active = false;
      window.clearTimeout(timer);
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
