"use client";

import { LoaderCircle } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";

export default function GlobalLoading() {
  const { t } = useI18n();

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-dvh w-full flex-col items-center justify-center gap-3 bg-background px-4 text-foreground"
    >
      <LoaderCircle
        className="size-8 text-primary motion-safe:animate-spin"
        aria-hidden="true"
      />
      <p className="text-sm font-medium text-muted-foreground">
        {t("common.loadingScreen")}
      </p>
    </div>
  );
}
