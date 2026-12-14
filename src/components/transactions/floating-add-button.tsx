"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

export function FloatingAddButton({
  onClick,
  open = false,
}: {
  onClick: (triggerEl?: HTMLElement | null) => void;
  open?: boolean;
}) {
  const { t } = useI18n();
  const { isFull } = useMotion();
  const btnRef = React.useRef<HTMLButtonElement | null>(null);

  const handlePress = () => {
    onClick(btnRef.current);
  };

  return (
    <button
      ref={btnRef}
      type="button"
      data-testid="floating-add-btn"
      aria-expanded={open}
      onClick={handlePress}
      aria-label={t("add.quickAddFabLabel")}
      title={t("add.quickAddFabLabel")}
      style={
        isFull && !open ? { viewTransitionName: "mm-quick-add-surface" } : undefined
      }
      className={cn(
        "btn-gold-gradient mm-squash-press fixed bottom-20 right-4 z-30 flex size-14 cursor-pointer items-center justify-center rounded-full shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:bottom-6 md:right-6"
      )}
    >
      <Plus
        className={cn(
          "size-6 stroke-[2.5] transition-transform duration-200",
          isFull && open && "rotate-45 scale-90"
        )}
        aria-hidden="true"
      />
    </button>
  );
}
