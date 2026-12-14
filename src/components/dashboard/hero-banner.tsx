"use client";

import * as React from "react";
import Image from "next/image";
import { Plus } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";

export const HeroBanner = React.memo(function HeroBanner({
  displayName,
  greetingBucket,
  onAddTransaction,
}: {
  displayName: string | null;
  greetingBucket: "morning" | "afternoon" | "evening";
  onAddTransaction: () => void;
}) {
  const { t } = useI18n();

  const greetingWord =
    greetingBucket === "morning"
      ? t("dashboard.greetingMorning")
      : greetingBucket === "afternoon"
        ? t("dashboard.greetingAfternoon")
        : t("dashboard.greetingEvening");

  const greetingText = displayName
    ? t("dashboard.greetingWithName", { greeting: greetingWord, name: displayName })
    : greetingWord;

  return (
    <section
      aria-label={t("dashboard.heroHeadline")}
      className="hero-brand-card relative overflow-hidden rounded-[20px] p-5 sm:p-6"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 max-w-md space-y-2.5">
          <p className="text-xs font-semibold text-accent-foreground">{greetingText}</p>
          <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-[28px]">
            {t("dashboard.heroHeadline")}
          </h1>
          <p className="text-xs leading-relaxed text-hero-subtext sm:text-sm">
            {t("dashboard.heroSubtitle")}
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={onAddTransaction}
              className="btn-brand-primary mm-squash-press inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-5 text-xs font-semibold shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
            >
              <Plus className="size-4 shrink-0" aria-hidden="true" />
              <span>{t("dashboard.addTransactionCta")}</span>
            </button>
          </div>
        </div>

        <div className="hidden shrink-0 items-center justify-end sm:flex">
          <Image
            src="/images/dashboard-hero.jpg"
            alt={t("dashboard.heroImageAlt")}
            width={480}
            height={360}
            loading="lazy"
            className="h-36 w-48 rounded-2xl border border-border/70 object-cover shadow-sm lg:h-40 lg:w-56"
          />
        </div>
      </div>
    </section>
  );
});
