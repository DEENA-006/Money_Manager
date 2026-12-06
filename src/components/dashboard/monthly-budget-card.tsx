"use client";

import Link from "next/link";
import { PiggyBank } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";

export function MonthlyBudgetCard({
  loading,
  error,
  onRetry,
}: {
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();

  return (
    <WidgetCard title={t("dashboard.monthlyBudgetTitle")}>
      {loading ? (
        <WidgetSkeleton rows={2} />
      ) : error ? (
        <WidgetError
          message={t("dashboard.loadErrorBody")}
          retryLabel={t("common.retry")}
          onRetry={onRetry}
        />
      ) : (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-6 text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <PiggyBank className="size-5" aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-semibold text-foreground">
            {t("dashboard.monthlyBudgetEmptyTitle")}
          </p>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            {t("dashboard.monthlyBudgetEmptyBody")}
          </p>
          <Link
            href="/coming-soon?feature=budget"
            className="btn-brand-primary mt-4 inline-flex min-h-11 items-center rounded-xl px-4 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("dashboard.monthlyBudgetCta")}
          </Link>
        </div>
      )}
    </WidgetCard>
  );
}
