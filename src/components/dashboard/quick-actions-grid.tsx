"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeftRight, PieChart, Target, Wallet } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { ScrollSnapCarousel } from "@/components/motion/scroll-snap-carousel";

export const QuickActionsGrid = React.memo(function QuickActionsGrid({
  onAddTransaction,
}: {
  onAddTransaction: () => void;
}) {
  const { t } = useI18n();

  const cards = [
    <button
      key="add"
      type="button"
      onClick={onAddTransaction}
      style={{ "--stagger-index": 0 } as React.CSSProperties}
      className="card-soft-surface mm-squash-press mm-stagger flex min-h-11 w-full cursor-pointer flex-col items-center justify-start gap-2 rounded-[18px] bg-card p-4 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
    </button>,

    <Link
      key="goals"
      href="/goals"
      prefetch={false}
      style={{ "--stagger-index": 1 } as React.CSSProperties}
      className="card-soft-surface mm-squash-press mm-stagger relative flex min-h-11 w-full flex-col items-center justify-start gap-2 rounded-[18px] bg-card p-4 text-center hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex size-11 items-center justify-center rounded-full bg-qa-blue-bg text-qa-blue-fg">
        <Target className="size-5" aria-hidden="true" />
      </span>
      <span className="text-xs font-semibold text-foreground sm:text-sm">
        {t("dashboard.quickActions.goalTitle")}
      </span>
      <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
        {t("dashboard.quickActions.goalDesc")}
      </span>
    </Link>,

    <Link
      key="budget"
      href="/budget"
      prefetch={false}
      style={{ "--stagger-index": 2 } as React.CSSProperties}
      className="card-soft-surface mm-squash-press mm-stagger relative flex min-h-11 w-full flex-col items-center justify-start gap-2 rounded-[18px] bg-card p-4 text-center hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex size-11 items-center justify-center rounded-full bg-qa-amber-bg text-qa-amber-fg">
        <PieChart className="size-5" aria-hidden="true" />
      </span>
      <span className="text-xs font-semibold text-foreground sm:text-sm">
        {t("dashboard.quickActions.budgetTitle")}
      </span>
      <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
        {t("dashboard.quickActions.budgetDesc")}
      </span>
    </Link>,

    <Link
      key="balance"
      href="/balance"
      prefetch={false}
      style={{ "--stagger-index": 3 } as React.CSSProperties}
      className="card-soft-surface mm-squash-press mm-stagger flex min-h-11 w-full flex-col items-center justify-start gap-2 rounded-[18px] bg-card p-4 text-center hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
    </Link>,
  ];

  return (
    <ScrollSnapCarousel
      ariaLabel={t("dashboard.quickActions.addTitle")}
      trackTestId="quick-actions-carousel"
      desktopBreakpoint="sm"
      desktopGridClassName="sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:pb-0 lg:grid-cols-4 lg:gap-4"
      slideClassName="flex w-[64%] shrink-0 snap-start sm:w-auto"
      itemLabels={[
        t("dashboard.quickActions.addTitle"),
        t("dashboard.quickActions.goalTitle"),
        t("dashboard.quickActions.budgetTitle"),
        t("dashboard.quickActions.balanceTitle"),
      ]}
      items={cards}
    />
  );
});
