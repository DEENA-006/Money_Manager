"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowLeft,
  BookOpen,
  FileText,
  Info,
  Lock,
  ShieldCheck,
  UserCircle2,
} from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";

export interface LegalSectionItem {
  id: string;
  icon: LucideIcon;
  title: string;
  body: string;
}

interface LegalDocumentViewProps {
  title: string;
  lastUpdated: string;
  draftNotice: string;
  intro: string;
  sections: LegalSectionItem[];
  otherLegalHref: "/privacy" | "/terms";
  otherLegalLabel: string;
  helpLabel: string;
  backHomeLabel: string;
}

/**
 * Shared legal document view for Privacy Policy and Terms of Service.
 * Renders a plain-language header, draft disclaimer banner, numbered cards,
 * and accessible cross-navigation links (44px+ targets, single-column at 360px).
 */
export function LegalDocumentView({
  title,
  lastUpdated,
  draftNotice,
  intro,
  sections,
  otherLegalHref,
  otherLegalLabel,
  helpLabel,
  backHomeLabel,
}: LegalDocumentViewProps) {
  const { t } = useI18n();

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
            {title}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">{lastUpdated}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={otherLegalHref}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{otherLegalLabel}</span>
          </Link>
          <Link
            href="/help"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BookOpen className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{helpLabel}</span>
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
            <span>{backHomeLabel}</span>
          </Link>
        </div>
      </div>

      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-primary/35 bg-accent p-4 text-sm font-medium text-accent-foreground"
      >
        <Info className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        <p className="min-w-0 leading-relaxed">{draftNotice}</p>
      </div>

      <p className="card-gold-surface rounded-2xl bg-card p-4 text-sm leading-relaxed text-card-foreground">
        {intro}
      </p>

      <div className="grid min-w-0 gap-4">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <section
              key={section.id}
              aria-labelledby={`legal-section-${section.id}`}
              className="card-gold-surface min-w-0 rounded-2xl bg-card p-4 sm:p-5"
            >
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 space-y-1.5">
                  <h2
                    id={`legal-section-${section.id}`}
                    className="text-base font-semibold leading-snug text-foreground"
                  >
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

      <nav
        aria-label={t("nav.mainLabel")}
        className="card-gold-surface flex flex-wrap items-center gap-2 rounded-2xl bg-card p-3 sm:p-4"
      >
        <Link
          href="/security"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          <Lock className="size-4 text-primary" aria-hidden="true" />
          <span>{t("security.title")}</span>
        </Link>
        <Link
          href="/account"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          <UserCircle2 className="size-4 text-primary" aria-hidden="true" />
          <span>{t("nav.account")}</span>
        </Link>
        <Link
          href={otherLegalHref}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
          <span>{otherLegalLabel}</span>
        </Link>
      </nav>
    </div>
  );
}
