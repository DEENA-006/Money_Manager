"use client";

import Link from "next/link";
import { ArrowLeft, Lock, ShieldCheck, Clock, Trash2 } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { useI18n } from "@/components/providers/i18n-provider";

export default function PrivacyPage() {
  const { t } = useI18n();

  const sections = [
    {
      icon: Lock,
      title: t("privacy.sections.ownershipTitle"),
      body: t("privacy.sections.ownershipBody"),
    },
    {
      icon: Clock,
      title: t("privacy.sections.datesTitle"),
      body: t("privacy.sections.datesBody"),
    },
    {
      icon: ShieldCheck,
      title: t("privacy.sections.consentsTitle"),
      body: t("privacy.sections.consentsBody"),
    },
    {
      icon: Trash2,
      title: t("privacy.sections.controlTitle"),
      body: t("privacy.sections.controlBody"),
    },
  ];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              {t("privacy.title")}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("privacy.lastUpdated")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/settings#security"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Lock className="size-4 text-primary" aria-hidden="true" />
              <span>{t("security.title")}</span>
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span>{t("privacy.backHome")}</span>
            </Link>
          </div>
        </div>

        <p className="card-gold-surface rounded-2xl bg-card p-4 text-sm leading-relaxed text-card-foreground">
          {t("privacy.intro")}
        </p>

        <div className="grid gap-4">
          {sections.map((section) => {
            const Icon = section.icon;
            return (
              <section
                key={section.title}
                className="card-gold-surface rounded-2xl bg-card p-4 sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 space-y-1.5">
                    <h2 className="text-base font-semibold leading-snug">
                      {section.title}
                    </h2>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {section.body}
                    </p>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
