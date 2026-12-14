"use client";

import * as React from "react";
import {
  QuickAddForm,
  type QuickAddFormProps,
} from "@/components/transactions/quick-add-form";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  computeOriginFromRect,
  getElementRectSnapshot,
  runWithViewTransition,
  useMotion,
  useSheetGesture,
  type OriginPoint,
} from "@/lib/motion";

interface QuickAddSheetProps extends Omit<QuickAddFormProps, "mode" | "onClose"> {
  open: boolean;
  onClose: () => void;
  originRect?: { left: number; top: number; width: number; height: number } | null;
  triggerRef?: React.RefObject<HTMLElement | null>;
}

const DEFAULT_SHEET_ORIGIN: OriginPoint = { originX: "88%", originY: "90%" };

export function QuickAddSheet({
  open,
  onClose,
  originRect,
  triggerRef,
  ...rest
}: QuickAddSheetProps) {
  const { t } = useI18n();
  const { mode, isOff } = useMotion();
  const [rendered, setRendered] = React.useState(open);
  const [closing, setClosing] = React.useState(false);
  const [originState, setOriginState] =
    React.useState<OriginPoint>(DEFAULT_SHEET_ORIGIN);
  const closeTimerRef = React.useRef<number | null>(null);
  const openerRef = React.useRef<HTMLElement | null>(null);
  const panelRef = React.useRef<HTMLDivElement | null>(null);

  const restoreFocusToTrigger = React.useCallback(() => {
    const target =
      triggerRef?.current ??
      openerRef.current ??
      (typeof document !== "undefined"
        ? (document.querySelector(
            '[data-testid="floating-add-btn"]'
          ) as HTMLElement | null)
        : null);
    if (target && typeof target.focus === "function" && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  }, [triggerRef]);

  const requestClose = React.useCallback(() => {
    if (closing) return;
    setClosing(false);
    setRendered(false);
    runWithViewTransition(
      mode,
      () => {
        onClose();
      },
      () => {
        window.requestAnimationFrame(restoreFocusToTrigger);
      }
    );
  }, [closing, mode, onClose, restoreFocusToTrigger]);

  React.useEffect(() => {
    if (open) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (
        typeof document !== "undefined" &&
        document.activeElement instanceof HTMLElement
      ) {
        openerRef.current = document.activeElement;
      }
      const nextOrigin = originRect
        ? computeOriginFromRect(originRect)
        : typeof document !== "undefined"
          ? computeOriginFromRect(
              getElementRectSnapshot(
                (document.querySelector(
                  '[data-testid="floating-add-btn"]'
                ) as HTMLElement | null) ?? openerRef.current
              )
            )
          : DEFAULT_SHEET_ORIGIN;

      const openTimer = window.setTimeout(() => {
        setOriginState(nextOrigin);
        setClosing(false);
        setRendered(true);
      }, 0);
      return () => window.clearTimeout(openTimer);
    } else if (rendered && !closing) {
      const hideTimer = window.setTimeout(() => {
        setClosing(false);
        setRendered(false);
      }, 0);
      return () => window.clearTimeout(hideTimer);
    }
  }, [open, rendered, closing, originRect]);

  React.useEffect(
    () => () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    },
    []
  );

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, requestClose]);

  const { dragY, isDragging, sheetGestureProps } = useSheetGesture({
    open: open && rendered,
    mode,
    panelRef,
    onDismiss: requestClose,
  });

  if (!open && !rendered) return null;

  const activeOrigin = originRect ? computeOriginFromRect(originRect) : originState;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("add.title")}
      data-testid="quick-add-sheet-backdrop"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        {...sheetGestureProps}
        data-closing={closing ? "true" : "false"}
        data-testid="quick-add-sheet-panel"
        style={
          {
            "--origin-x": activeOrigin.originX,
            "--origin-y": activeOrigin.originY,
            ...(dragY !== 0
              ? {
                  transform: `translate3d(0, ${dragY}px, 0)`,
                  transition: isDragging
                    ? "none"
                    : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
                }
              : {}),
            ...(mode === "full" && !closing
              ? { viewTransitionName: "mm-quick-add-surface" }
              : {}),
          } as React.CSSProperties
        }
        className={`card-gold-surface ${
          isOff ? "" : "mm-origin-sheet"
        } max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-y-contain rounded-t-3xl bg-background p-4 pb-6 shadow-2xl sm:rounded-3xl sm:p-5`}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border sm:hidden" />
        <QuickAddForm mode="sheet" onClose={requestClose} {...rest} />
      </div>
    </div>
  );
}
