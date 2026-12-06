"use client";

import { Plus } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";

export function FloatingAddButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t("add.quickAddFabLabel")}
      title={t("add.quickAddFabLabel")}
      className="btn-gold-gradient fixed bottom-20 right-4 z-30 flex size-14 cursor-pointer items-center justify-center rounded-full shadow-lg transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:bottom-6 md:right-6"
    >
      <Plus className="size-6 stroke-[2.5]" aria-hidden="true" />
    </button>
  );
}
