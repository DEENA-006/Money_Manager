"use client";

import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { useI18n } from "@/components/providers/i18n-provider";

export function SetupRequiredNotice() {
  const { t } = useI18n();
  return (
    <AppShell>
      <div className="mx-auto max-w-md space-y-3 rounded-3xl border border-border bg-card p-6 text-center">
        <h1 className="text-base font-semibold">{t("common.setupNeeded")}</h1>
        <p className="text-xs text-muted-foreground">{t("common.setupHint")}</p>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground"
        >
          {t("common.backHome")}
        </Link>
      </div>
    </AppShell>
  );
}
