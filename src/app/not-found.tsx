"use client";

import Link from "next/link";
import { ArrowLeft, SearchX } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { useI18n } from "@/components/providers/i18n-provider";

export default function NotFound() {
  const { t } = useI18n();

  return (
    <AppShell>
      <div className="mx-auto my-8 max-w-md rounded-3xl border border-border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <SearchX className="size-6" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight">
          {t("common.notFoundTitle")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("common.notFoundBody")}</p>
        <Link
          href="/"
          className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>{t("common.backHome")}</span>
        </Link>
      </div>
    </AppShell>
  );
}
