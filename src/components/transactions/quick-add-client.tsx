"use client";

import * as React from "react";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import type {
  LocalCategory,
  LocalSettings,
  LocalShortcut,
  LocalTransaction,
} from "@/lib/offline/db";
import { AppShell } from "@/components/layout/app-shell";
import { QuickAddForm } from "@/components/transactions/quick-add-form";
import { QuickAddSkeleton } from "@/components/ui/skeletons";

const emptySubscribe = () => () => {};

interface QuickAddClientProps {
  userId: string;
  userEmail: string | null;
  initialSettings: LocalSettings | null;
  hasHousehold: boolean;
  initialDate?: string | null;
  initialCategories?: LocalCategory[];
  initialShortcuts?: LocalShortcut[];
  initialTransactions?: LocalTransaction[];
}

export function QuickAddClient({
  userId,
  userEmail,
  initialSettings,
  hasHousehold,
  initialDate,
  initialCategories,
  initialShortcuts,
  initialTransactions,
}: QuickAddClientProps) {
  const isHydrated = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const workspace = useWorkspaceData(userId, initialSettings, null, null, {
    categories: initialCategories,
    shortcuts: initialShortcuts,
    transactions: initialTransactions,
  });

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      timezone={workspace.settings?.timezone ?? initialSettings?.timezone ?? null}
      serverPalette={workspace.settings?.palette ?? initialSettings?.palette ?? null}
    >
      {!isHydrated || workspace.loading ? (
        <QuickAddSkeleton />
      ) : (
        <QuickAddForm
          mode="page"
          userId={userId}
          settings={workspace.settings ?? initialSettings}
          categories={workspace.categories}
          shortcuts={workspace.shortcuts}
          transactions={workspace.transactions}
          hasHousehold={hasHousehold}
          initialDate={initialDate}
          onTransactionSaved={(tx) =>
            workspace.setTransactions((prev) => [
              tx,
              ...prev.filter((row) => row.id !== tx.id),
            ])
          }
          onTransactionRemoved={(id) =>
            workspace.setTransactions((prev) => prev.filter((row) => row.id !== id))
          }
          onShortcutCreated={(sc) => workspace.setShortcuts((prev) => [...prev, sc])}
          onShortcutDeleted={(id) =>
            workspace.setShortcuts((prev) => prev.filter((s) => s.id !== id))
          }
        />
      )}
    </AppShell>
  );
}
