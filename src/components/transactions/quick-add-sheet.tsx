"use client";

import * as React from "react";
import {
  QuickAddForm,
  type QuickAddFormProps,
} from "@/components/transactions/quick-add-form";
import { useI18n } from "@/components/providers/i18n-provider";

interface QuickAddSheetProps extends Omit<QuickAddFormProps, "mode" | "onClose"> {
  open: boolean;
  onClose: () => void;
}

export function QuickAddSheet({ open, onClose, ...rest }: QuickAddSheetProps) {
  const { t } = useI18n();

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("add.title")}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="card-gold-surface mm-overlay-enter max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-background p-4 pb-6 shadow-2xl sm:rounded-3xl sm:p-5">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border sm:hidden" />
        <QuickAddForm mode="sheet" onClose={onClose} {...rest} />
      </div>
    </div>
  );
}
