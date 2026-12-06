"use client";

import Link from "next/link";
import { ArrowLeftRight, PieChart, Target, Wallet } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";

export function QuickActionsGrid({
  onAddTransaction,
}: {
  onAddTransaction: () => void;
}) {
  const { t } = useI18n();

  return (
    <section
      aria-label={t("dashboard.quickActions.addTitle")}
      className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4"
    >
      <button
        type="button"
        onClick={onAddTransaction}
        className="card-soft-surface flex min-h-11 cursor-pointer flex-col items-center justify-start gap-2 rounded-[18px] bg-card p-4 text-center transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex size-11 items-center justify-center rounded-full bg-qa-mint-bg text-qa-mint-fg">
          <ArrowLeftRight className="size-5" aria-hidden="true" />
        </span>
        <span className="text-xs font-semibold text-foreground sm:text-sm">
          {t("dashboard.quickActions.addTitle")}
        </span>
        <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
          {t("dashboard.quickActions.addDesc")}
        </span>
      </button>

      <Link
        href="/coming-soon?feature=goals"
        className="card-soft-surface relative flex min-h-11 flex-col items-center justify-start gap-2 rounded-[18px] bg-card p-4 text-center transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground sm:absolute sm:right-2.5 sm:top-2.5">
          {t("dashboard.soonTag")}
        </span>
        <span className="flex size-11 items-center justify-center rounded-full bg-qa-blue-bg text-qa-blue-fg">
          <Target className="size-5" aria-hidden="true" />
        </span>
        <span className="text-xs font-semibold text-foreground sm:text-sm">
          {t("dashboard.quickActions.goalTitle")}
        </span>
        <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
          {t("dashboard.quickActions.goalDesc")}
        </span>
      </Link>

      <Link
        href="/coming-soon?feature=budget"
        className="card-soft-surface relative flex min-h-11 flex-col items-center justify-start gap-2 rounded-[18px] bg-card p-4 text-center transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground sm:absolute sm:right-2.5 sm:top-2.5">
          {t("dashboard.soonTag")}
        </span>
        <span className="flex size-11 items-center justify-center rounded-full bg-qa-amber-bg text-qa-amber-fg">
          <PieChart className="size-5" aria-hidden="true" />
        </span>
        <span className="text-xs font-semibold text-foreground sm:text-sm">
          {t("dashboard.quickActions.budgetTitle")}
        </span>
        <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
          {t("dashboard.quickActions.budgetDesc")}
        </span>
      </Link>

      <Link
        href="/coming-soon?feature=balance"
        className="card-soft-surface flex min-h-11 flex-col items-center justify-start gap-2 rounded-[18px] bg-card p-4 text-center transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex size-11 items-center justify-center rounded-full bg-qa-purple-bg text-qa-purple-fg">
          <Wallet className="size-5" aria-hidden="true" />
        </span>
        <span className="text-xs font-semibold text-foreground sm:text-sm">
          {t("dashboard.quickActions.balanceTitle")}
        </span>
        <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
          {t("dashboard.quickActions.balanceDesc")}
        </span>
      </Link>
    </section>
  );
}
