"use client";

import * as React from "react";
import Link from "next/link";
import { Repeat, Smartphone, X } from "lucide-react";
import { SUPPORTED_LOCALES, type AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import { useI18n } from "@/components/providers/i18n-provider";
import type {
  ThemePalette,
  ThemePreference,
} from "@/components/providers/theme-provider";
import { useSheetGesture, type OriginPoint } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { SidebarNavItem } from "@/components/layout/app-shell";

export interface MoreSheetPanelProps {
  open: boolean;
  closing: boolean;
  isOff: boolean;
  isFull: boolean;
  origin: OriginPoint;
  pathname: string;
  activeFeature: string | null;
  isAuthenticated: boolean;
  sidebarItems: SidebarNavItem[];
  locale: AppLocale;
  theme: ThemePreference;
  palette: ThemePalette;
  ThemeIcon: React.ComponentType<{ className?: string }>;
  onChangeLocale: (next: AppLocale) => void;
  onCycleTheme: () => void;
  onTogglePalette: () => void;
  onClose: (restoreFocus?: boolean) => void;
  onDismissComplete: () => void;
}

export function MoreSheetPanel({
  open,
  closing,
  isOff,
  isFull,
  origin,
  pathname,
  activeFeature,
  isAuthenticated,
  sidebarItems,
  locale,
  theme,
  palette,
  ThemeIcon,
  onChangeLocale,
  onCycleTheme,
  onTogglePalette,
  onClose,
  onDismissComplete,
}: MoreSheetPanelProps) {
  const { t } = useI18n();
  const morePanelRef = React.useRef<HTMLDivElement | null>(null);
  const moreCloseBtnRef = React.useRef<HTMLButtonElement | null>(null);
  React.useEffect(() => {
    if (!open || closing) return;
    const raf = window.requestAnimationFrame(() => {
      moreCloseBtnRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, closing]);
  const {
    dragY: moreDragY,
    isDragging: moreDragging,
    sheetGestureProps: moreGestureProps,
  } = useSheetGesture({
    open,
    mode: isOff ? "off" : isFull ? "full" : "reduced",
    panelRef: morePanelRef,
    onDismiss: () => onClose(true),
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("nav.allNavigation")}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(true);
      }}
    >
      <div
        ref={morePanelRef}
        {...moreGestureProps}
        data-testid="more-sheet-panel"
        data-closing={closing ? "true" : "false"}
        style={
          {
            "--origin-x": origin.originX,
            "--origin-y": origin.originY,
            ...(moreDragY !== 0
              ? {
                  transform: `translate3d(0, ${moreDragY}px, 0)`,
                  transition: moreDragging
                    ? "none"
                    : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
                }
              : {}),
          } as React.CSSProperties
        }
        className={cn(
          "card-soft-surface max-h-[85dvh] w-full max-w-md overflow-y-auto overscroll-y-contain rounded-t-3xl bg-card p-5 pb-7 shadow-2xl sm:rounded-3xl",
          !isOff && "mm-origin-sheet"
        )}
      >
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border sm:hidden" />
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">
            {t("nav.allNavigation")}
          </h2>
          <button
            ref={moreCloseBtnRef}
            type="button"
            aria-label={t("common.closeMenu")}
            onClick={() => onClose(true)}
            className="hit-extend flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = item.match(pathname, activeFeature);
            return (
              <Link
                key={item.id}
                href={item.href}
                prefetch={false}
                onClick={onDismissComplete}
                className={cn(
                  "flex min-h-11 items-center gap-2.5 rounded-2xl border px-3 py-2 text-xs font-medium",
                  active
                    ? "border-primary/40 bg-accent text-accent-foreground"
                    : "border-border bg-background text-foreground hover:bg-muted"
                )}
              >
                <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
          {isAuthenticated && (
            <>
              <Link
                href="/recurring"
                prefetch={false}
                onClick={onDismissComplete}
                className="flex min-h-11 items-center gap-2.5 rounded-2xl border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                <Repeat className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">{t("nav.recurring")}</span>
              </Link>
              <Link
                href="/install"
                prefetch={false}
                onClick={onDismissComplete}
                className="flex min-h-11 items-center gap-2.5 rounded-2xl border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                <Smartphone
                  className="size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span className="truncate">{t("nav.installApp")}</span>
              </Link>
            </>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <select
            aria-label={t("common.language")}
            value={locale}
            onChange={(e) => onChangeLocale(e.target.value as AppLocale)}
            className="h-11 flex-1 rounded-xl border border-input bg-background px-2.5 text-xs"
          >
            {SUPPORTED_LOCALES.map((code) => (
              <option key={code} value={code}>
                {LOCALE_LABELS[code].nativeName}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onCycleTheme}
            className="mm-squash-press flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-medium"
          >
            <span key={theme} className={!isOff ? "mm-icon-morph" : undefined}>
              <ThemeIcon className="size-4" aria-hidden="true" />
            </span>
            <span className="capitalize">{theme}</span>
          </button>
          <button
            type="button"
            onClick={onTogglePalette}
            className="mm-squash-press flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-medium"
          >
            <span
              key={palette}
              className={cn(
                "size-2.5 shrink-0 rounded-full",
                !isOff && "mm-icon-morph",
                palette === "gold" ? "swatch-gold-dot" : "swatch-green-dot"
              )}
              aria-hidden="true"
            />
            {t(`common.palettes.${palette}`)}
          </button>
        </div>
      </div>
    </div>
  );
}
