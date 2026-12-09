"use client";

import * as React from "react";
import Link from "next/link";
import { PieChart, Settings, Target, Users } from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { formatCurrency } from "@/lib/format/currency";
import type { Phase4WorkspaceBundle } from "@/lib/decisions/types";
import type { LocalCategory, LocalSettings } from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import {
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";
import { HouseholdSection } from "@/components/household/household-section";

export interface HouseholdClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  initialSettings: LocalSettings | null;
  initialCategories?: LocalCategory[];
  initialDecisions?: Phase4WorkspaceBundle;
}

export function HouseholdClient({
  userId,
  userEmail,
  displayName = null,
  initialSettings,
  initialCategories = [],
  initialDecisions,
}: HouseholdClientProps) {
  const { locale, t } = useI18n();
  const workspace = useWorkspaceData(userId, initialSettings, null, initialDecisions);

  const effectiveSettings = workspace.settings ?? initialSettings;
  const timezone = effectiveSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = effectiveSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = effectiveSettings?.number_format ?? "auto";

  const activeCategories =
    workspace.categories.length > 0 || !workspace.loading
      ? workspace.categories
      : initialCategories;
  const activeBudgets =
    workspace.budgets.length > 0 || !workspace.loading
      ? workspace.budgets
      : (initialDecisions?.budgets ?? []);
  const activeGoals =
    workspace.goals.length > 0 || !workspace.loading
      ? workspace.goals
      : (initialDecisions?.goals ?? []);

  const sharedBudgets = activeBudgets.filter((b) => Boolean(b.household_id));
  const sharedGoals = activeGoals.filter((g) => Boolean(g.household_id));
  const catMap = React.useMemo(
    () => new Map(activeCategories.map((c) => [c.id, c])),
    [activeCategories]
  );

  React.useEffect(() => {
    document.title = `${t("household.pageTitle")} | ${APP_CONFIG.name}`;
  }, [t]);

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={timezone}
      serverPalette={effectiveSettings?.palette ?? null}
      wideLayout
    >
      <div data-testid="household-page-root" className="w-full min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {t("household.title")}
            </h1>
            <p className="mt-0.5 break-words text-sm text-muted-foreground">
              {t("household.subtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/budget"
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <PieChart className="size-4 text-primary" aria-hidden="true" />
              <span>{t("nav.budget")}</span>
            </Link>
            <Link
              href="/goals"
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <Target className="size-4 text-primary" aria-hidden="true" />
              <span>{t("nav.goals")}</span>
            </Link>
            <Link
              href="/settings"
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <Settings className="size-4 text-primary" aria-hidden="true" />
              <span>{t("nav.settings")}</span>
            </Link>
          </div>
        </div>

        {workspace.error && !effectiveSettings ? (
          <WidgetError
            message={t("common.errorTitle")}
            retryLabel={t("common.retry")}
            onRetry={() => void workspace.reload()}
          />
        ) : (
          <div className="space-y-5">
            <HouseholdSection
              userId={userId}
              workspace={workspace}
              currency={currency}
              variant="page"
            />

            {/* Shared Budgets & Goals options summary */}
            <WidgetCard
              title={t("household.sharedBudgetsGoalsTitle")}
              subtitle={t("household.sharedBudgetsGoalsSubtitle")}
              headerRight={
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <Users className="size-4" aria-hidden="true" />
                </span>
              }
            >
              {workspace.loading &&
              sharedBudgets.length === 0 &&
              sharedGoals.length === 0 ? (
                <WidgetSkeleton rows={2} />
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="min-w-0 space-y-2.5 rounded-2xl border border-border bg-background/60 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground">
                        {t("nav.budget")} ({sharedBudgets.length})
                      </p>
                      <Link
                        href="/budget"
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        {t("household.manageSharedBudgets")}
                      </Link>
                    </div>
                    {sharedBudgets.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {t("household.sharedBudgetsEmpty")}
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {sharedBudgets.slice(0, 5).map((b) => {
                          const cat = b.category_id
                            ? catMap.get(b.category_id)
                            : undefined;
                          const label = b.category_id
                            ? cat
                              ? resolveCategoryLabel(cat, locale)
                              : t("categories.others")
                            : t("decisions.overallBudgetLabel");
                          return (
                            <li
                              key={b.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                            >
                              <span className="truncate font-medium text-foreground">
                                {label}
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-foreground">
                                {formatCurrency(String(b.amount), {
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
                  </div>

                  <div className="min-w-0 space-y-2.5 rounded-2xl border border-border bg-background/60 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground">
                        {t("nav.goals")} ({sharedGoals.length})
                      </p>
                      <Link
                        href="/goals"
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        {t("household.manageSharedGoals")}
                      </Link>
                    </div>
                    {sharedGoals.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {t("household.sharedGoalsEmpty")}
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {sharedGoals.slice(0, 5).map((g) => (
                          <li
                            key={g.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                          >
                            <span className="truncate font-medium text-foreground">
                              {g.name}
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-foreground">
                              {formatCurrency(String(g.current_amount), {
                                currency,
                                numberFormat,
                                locale,
                              })}{" "}
                              /{" "}
                              {formatCurrency(String(g.target_amount), {
                                currency,
                                numberFormat,
                                locale,
                              })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </WidgetCard>
          </div>
        )}
      </div>
    </AppShell>
  );
}
