"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  CloudUpload,
  Download,
  FileText,
  Lock,
  PiggyBank,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Users,
  WifiOff,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { useI18n } from "@/components/providers/i18n-provider";
import type { ThemePalette } from "@/components/providers/theme-provider";

interface HelpGuideClientProps {
  userId?: string | null;
  userEmail?: string | null;
  displayName?: string | null;
  timezone?: string | null;
  serverPalette?: ThemePalette | null;
}

interface GuideTopic {
  id: string;
  icon: LucideIcon;
  titleKey: string;
  bodyKey: string;
  href: string;
}

const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: "install",
    icon: Smartphone,
    titleKey: "help.guides.installTitle",
    bodyKey: "help.guides.installBody",
    href: "/install",
  },
  {
    id: "reminders",
    icon: Bell,
    titleKey: "help.guides.remindersTitle",
    bodyKey: "help.guides.remindersBody",
    href: "/settings",
  },
  {
    id: "add-entry",
    icon: Zap,
    titleKey: "help.guides.addEntryTitle",
    bodyKey: "help.guides.addEntryBody",
    href: "/add",
  },
  {
    id: "offline",
    icon: WifiOff,
    titleKey: "help.guides.offlineTitle",
    bodyKey: "help.guides.offlineBody",
    href: "/today",
  },
  {
    id: "budgets-goals",
    icon: PiggyBank,
    titleKey: "help.guides.budgetsGoalsTitle",
    bodyKey: "help.guides.budgetsGoalsBody",
    href: "/budget",
  },
  {
    id: "reports",
    icon: BarChart3,
    titleKey: "help.guides.reportsTitle",
    bodyKey: "help.guides.reportsBody",
    href: "/reports",
  },
  {
    id: "app-lock",
    icon: Lock,
    titleKey: "help.guides.appLockTitle",
    bodyKey: "help.guides.appLockBody",
    href: "/security",
  },
  {
    id: "household",
    icon: Users,
    titleKey: "help.guides.householdTitle",
    bodyKey: "help.guides.householdBody",
    href: "/household",
  },
  {
    id: "backup",
    icon: CloudUpload,
    titleKey: "help.guides.backupTitle",
    bodyKey: "help.guides.backupBody",
    href: "/security",
  },
  {
    id: "export",
    icon: Download,
    titleKey: "help.guides.exportTitle",
    bodyKey: "help.guides.exportBody",
    href: "/account",
  },
  {
    id: "delete-account",
    icon: ShieldAlert,
    titleKey: "help.guides.deleteAccountTitle",
    bodyKey: "help.guides.deleteAccountBody",
    href: "/account",
  },
];

export function HelpGuideClient({
  userId = null,
  userEmail = null,
  displayName = null,
  timezone = null,
  serverPalette = null,
}: HelpGuideClientProps) {
  const { t } = useI18n();

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={timezone}
      serverPalette={serverPalette}
    >
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
              {t("help.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("help.subtitle")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/privacy"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ShieldCheck
                className="size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <span>{t("help.links.privacy")}</span>
            </Link>
            <Link
              href="/terms"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{t("help.links.terms")}</span>
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
              <span>{t("common.backHome")}</span>
            </Link>
          </div>
        </div>

        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          {GUIDE_TOPICS.map((topic) => {
            const Icon = topic.icon;
            return (
              <section
                key={topic.id}
                aria-labelledby={`help-topic-${topic.id}`}
                className="card-gold-surface flex min-w-0 flex-col justify-between gap-4 rounded-2xl bg-card p-4 sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 space-y-1.5">
                    <h2
                      id={`help-topic-${topic.id}`}
                      className="text-base font-semibold leading-snug text-foreground"
                    >
                      {t(topic.titleKey)}
                    </h2>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {t(topic.bodyKey)}
                    </p>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Link
                    href={topic.href}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>{t("help.openPage")}</span>
                    <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
