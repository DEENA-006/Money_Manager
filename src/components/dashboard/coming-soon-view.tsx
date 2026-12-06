"use client";

import Link from "next/link";
import {
  ArrowLeft,
  BarChart3,
  FileText,
  HelpCircle,
  PieChart,
  Plus,
  Sparkles,
  Target,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import type { ThemePalette } from "@/components/providers/theme-provider";
import { useI18n } from "@/components/providers/i18n-provider";

const FEATURE_META = {
  budget: {
    icon: PieChart,
    titleKey: "comingSoon.budgetTitle",
    descKey: "comingSoon.budgetDesc",
  },
  goals: {
    icon: Target,
    titleKey: "comingSoon.goalsTitle",
    descKey: "comingSoon.goalsDesc",
  },
  balance: {
    icon: Wallet,
    titleKey: "comingSoon.balanceTitle",
    descKey: "comingSoon.balanceDesc",
  },
  analytics: {
    icon: BarChart3,
    titleKey: "comingSoon.analyticsTitle",
    descKey: "comingSoon.analyticsDesc",
  },
  reports: {
    icon: FileText,
    titleKey: "comingSoon.reportsTitle",
    descKey: "comingSoon.reportsDesc",
  },
  support: {
    icon: HelpCircle,
    titleKey: "comingSoon.supportTitle",
    descKey: "comingSoon.supportDesc",
  },
} as const;

export type ComingSoonFeature = keyof typeof FEATURE_META;

export function ComingSoonView({
  feature,
  userId,
  userEmail,
  displayName,
  timezone,
  serverPalette = null,
}: {
  feature: ComingSoonFeature;
  userId: string | null;
  userEmail: string | null;
  displayName: string | null;
  timezone: string | null;
  serverPalette?: ThemePalette | null;
}) {
  const { t } = useI18n();
  const meta = FEATURE_META[feature] ?? FEATURE_META.budget;
  const Icon = meta.icon;

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={timezone}
      serverPalette={serverPalette}
    >
      <div className="mx-auto max-w-xl py-8">
        <section className="card-soft-surface rounded-[20px] bg-card p-6 text-center sm:p-8">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
            <Icon className="size-7" aria-hidden="true" />
          </div>

          <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>{t("comingSoon.badge")}</span>
          </span>

          <h1 className="font-display mt-3 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {t(meta.titleKey)}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            {t(meta.descKey)}
          </p>

          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="/"
              className="btn-brand-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span>{t("comingSoon.backToDashboard")}</span>
            </Link>
            <Link
              href="/add"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-5 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-4 text-primary" aria-hidden="true" />
              <span>{t("comingSoon.logEntry")}</span>
            </Link>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
