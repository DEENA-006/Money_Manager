"use client";

import * as React from "react";
import { LoaderCircle } from "lucide-react";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import type { LocalSettings } from "@/lib/offline/db";
import { AppShell } from "@/components/layout/app-shell";
import { QuickAddForm } from "@/components/transactions/quick-add-form";

interface QuickAddClientProps {
  userId: string;
  userEmail: string | null;
  initialSettings: LocalSettings | null;
  hasHousehold: boolean;
  initialDate?: string | null;
}

export function QuickAddClient({
  userId,
  userEmail,
  initialSettings,
  hasHousehold,
  initialDate,
}: QuickAddClientProps) {
  const workspace = useWorkspaceData(userId, initialSettings);

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      timezone={workspace.settings?.timezone ?? initialSettings?.timezone ?? null}
      serverPalette={workspace.settings?.palette ?? initialSettings?.palette ?? null}
    >
      {workspace.loading ? (
        <div className="flex min-h-48 items-center justify-center rounded-3xl border border-border bg-card p-6">
          <LoaderCircle
            className="size-6 text-primary motion-safe:animate-spin"
            aria-hidden="true"
          />
        </div>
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
            workspace.setTransactions((prev) => [tx, ...prev])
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
