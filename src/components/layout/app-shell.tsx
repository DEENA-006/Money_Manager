"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertCircle,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  HelpCircle,
  History,
  Home,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PieChart,
  PlusCircle,
  RefreshCw,
  Repeat,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  Target,
  Type,
  UserCog,
  Users,
  Wallet,
  WifiOff,
  X,
} from "lucide-react";
import { APP_CONFIG, SUPPORTED_LOCALES, type AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import { formatDateInTimezone } from "@/lib/datetime/timezone";
import { deriveDisplayNameAndInitials } from "@/lib/format/user-display";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  useTheme,
  type TextSizePreference,
  type ThemePalette,
  type ThemePreference,
} from "@/components/providers/theme-provider";
import { SyncProvider, useSync } from "@/components/providers/sync-provider";
import { useAccountStatus } from "@/components/account/account-status-context";
import { useAppLockInitial } from "@/components/security/app-lock-context";
import { AppLockGate } from "@/components/security/app-lock-gate";
import { BrandLogoMark } from "@/components/illustrations/moneymate-illustrations";

const PlantCoinsIllustrationLazy = React.lazy(() =>
  import("@/components/illustrations/moneymate-illustrations").then((m) => ({
    default: m.PlantCoinsIllustration,
  }))
);
import {
  computeOriginFromRect,
  getElementRectSnapshot,
  useMotion,
  type OriginPoint,
} from "@/lib/motion";

const MoreSheetPanelLazy = React.lazy(() =>
  import("@/components/layout/more-sheet").then((m) => ({
    default: m.MoreSheetPanel,
  }))
);
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  userId?: string | null;
  userEmail?: string | null;
  displayName?: string | null;
  timezone?: string | null;
  serverPalette?: ThemePalette | null;
  onSignOut?: () => void;
  wideLayout?: boolean;
}

export interface SidebarNavItem {
  id: string;
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (pathname: string, feature: string | null) => boolean;
}

function createMediaQuerySubscriber(query: string) {
  return (onStoreChange: () => void) => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return () => {};
    }
    const mql = window.matchMedia(query);
    if (!mql || typeof mql.addEventListener !== "function") {
      return () => {};
    }
    mql.addEventListener("change", onStoreChange);
    return () => mql.removeEventListener("change", onStoreChange);
  };
}

const subscribeLgViewport = createMediaQuerySubscriber("(min-width: 1024px)");
const subscribeMdViewport = createMediaQuerySubscriber("(min-width: 768px)");

function isViewportAtLeast(minWidth: number, query: string): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    const mql = window.matchMedia(query);
    if (mql && mql.media === query) {
      return Boolean(mql.matches);
    }
  }
  return window.innerWidth >= minWidth;
}

function useMediaMatches(
  minWidth: number,
  query: string,
  subscribe: (onStoreChange: () => void) => () => void
): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => isViewportAtLeast(minWidth, query),
    () => false
  );
}

interface AppNotificationItem {
  id: string;
  type:
    | "reminder"
    | "nudge"
    | "weekly_summary"
    | "budget_alert"
    | "due_reminder"
    | "unusual_spending"
    | "system";
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
  unusual_alert_id?: string | null;
}

function SyncPill({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const { status, pendingCount, isOnline, syncNow } = useSync();

  const label = !isOnline
    ? t("sync.offline")
    : status === "error"
      ? t("sync.error")
      : pendingCount > 0 || status === "pending"
        ? t("sync.pending", { count: pendingCount })
        : t("sync.synced");

  const Icon = !isOnline
    ? WifiOff
    : status === "error"
      ? AlertCircle
      : pendingCount > 0 || status === "pending"
        ? Clock
        : CheckCircle2;

  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      title={t("sync.syncNow")}
      aria-label={`${label} — ${t("sync.syncNow")}`}
      className={cn(
        "inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        compact
          ? "border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/25"
          : !isOnline || pendingCount > 0 || status === "pending"
            ? "border-warning/40 bg-warning-muted text-warning"
            : status === "error"
              ? "border-destructive/40 bg-expense-muted text-expense"
              : "border-border bg-card text-muted-foreground hover:bg-muted"
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
      {pendingCount > 0 && <RefreshCw className="size-3 shrink-0" aria-hidden="true" />}
    </button>
  );
}

function SidebarScrollArea({
  children,
  scrollMoreLabel,
}: {
  children: React.ReactNode;
  scrollMoreLabel: string;
}) {
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const [hasMoreBelow, setHasMoreBelow] = React.useState(false);

  const checkScroll = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el || el.offsetParent === null) return;
    const more = el.scrollHeight - el.scrollTop - el.clientHeight > 8;
    setHasMoreBelow(more);
  }, []);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const mql =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(min-width: 1024px)")
        : null;
    const isVisibleSidebar = el.offsetParent !== null || (mql ? mql.matches : false);
    const rafId = isVisibleSidebar ? window.requestAnimationFrame(checkScroll) : 0;
    el.addEventListener("scroll", checkScroll, { passive: true });
    window.addEventListener("resize", checkScroll);

    const observer =
      isVisibleSidebar && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(checkScroll)
        : null;
    observer?.observe(el);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      el.removeEventListener("scroll", checkScroll);
      window.removeEventListener("resize", checkScroll);
      observer?.disconnect();
    };
  }, [checkScroll]);

  const scrollDownStep = () => {
    scrollRef.current?.scrollBy({ top: 140, behavior: "smooth" });
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        className="no-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-8"
      >
        {children}
      </div>

      {hasMoreBelow && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-card via-card/90 to-transparent pt-4 pb-1">
          <button
            type="button"
            onClick={scrollDownStep}
            aria-label={scrollMoreLabel}
            title={scrollMoreLabel}
            className="pointer-events-auto flex size-11 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-7 items-center justify-center rounded-full border border-border bg-accent text-accent-foreground shadow-sm">
              <ChevronDown className="size-4" aria-hidden="true" />
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

function SwipeableNotificationItem({
  item,
  isUnread,
  showNormalAction,
  markingNormal,
  staggerIndex,
  isOff,
  dismissLabel,
  normalLabel,
  onRead,
  onNormal,
}: {
  item: AppNotificationItem;
  isUnread: boolean;
  showNormalAction: boolean;
  markingNormal: boolean;
  staggerIndex: number;
  isOff: boolean;
  dismissLabel: string;
  normalLabel: string;
  onRead: () => void;
  onNormal: () => void;
}) {
  const [dragX, setDragX] = React.useState(0);
  const swipeRef = React.useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    swiping: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    swiping: false,
  });

  return (
    <li
      style={
        staggerIndex < 8
          ? ({ "--stagger-index": staggerIndex } as React.CSSProperties)
          : undefined
      }
      className={cn(staggerIndex < 8 && "mm-stagger")}
    >
      <div
        onPointerDown={(e) => {
          if (isOff) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest("a, input, select")) return;
          swipeRef.current = {
            active: true,
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            swiping: false,
          };
        }}
        onPointerMove={(e) => {
          const s = swipeRef.current;
          if (!s.active || s.pointerId !== e.pointerId || isOff) return;
          const dx = e.clientX - s.startX;
          const dy = e.clientY - s.startY;
          if (!s.swiping) {
            if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
              s.active = false;
              return;
            }
            if (Math.abs(dx) < 12) return;
            s.swiping = true;
          }
          setDragX(Math.max(-96, Math.min(96, Math.round(dx))));
        }}
        onPointerUp={(e) => {
          const s = swipeRef.current;
          if (!s.active || s.pointerId !== e.pointerId) return;
          const dx = e.clientX - s.startX;
          const swiping = s.swiping;
          s.active = false;
          s.swiping = false;
          s.pointerId = null;
          if (swiping && Math.abs(dx) >= 56) {
            setDragX(0);
            onRead();
            return;
          }
          setDragX(0);
        }}
        onPointerCancel={() => {
          swipeRef.current.active = false;
          swipeRef.current.swiping = false;
          setDragX(0);
        }}
        style={{
          touchAction: "pan-y",
          transform: dragX !== 0 ? `translate3d(${dragX}px, 0, 0)` : undefined,
          opacity: dragX !== 0 ? Math.max(0.45, 1 - Math.abs(dragX) / 140) : undefined,
        }}
        className={cn(
          "w-full rounded-xl border p-2.5 transition-[transform,opacity,colors] duration-150",
          isUnread ? "border-primary/25 bg-accent/60" : "border-border bg-background/50"
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={onRead}
            className="min-w-0 flex-1 cursor-pointer rounded-lg text-left hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {item.title}
              </span>
              {isUnread && (
                <span
                  className="mt-1 size-2 shrink-0 rounded-full bg-primary"
                  aria-hidden="true"
                />
              )}
            </div>
            <p className="mt-0.5 line-clamp-3 text-xs text-muted-foreground">
              {item.body}
            </p>
          </button>
          {isUnread && (
            <button
              type="button"
              onClick={onRead}
              aria-label={dismissLabel}
              className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        {showNormalAction && (
          <div className="mt-2 flex items-center justify-end border-t border-border/60 pt-2">
            <button
              type="button"
              disabled={markingNormal}
              onClick={onNormal}
              className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border bg-card px-2.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              {normalLabel}
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

const NotificationBellMenu = React.memo(function NotificationBellMenu({
  variant,
  isAuthenticated,
  isOnline,
  isOff,
  isFull,
  onBeforeOpen,
}: {
  variant: "desktop" | "mobile";
  isAuthenticated: boolean;
  isOnline: boolean;
  isOff: boolean;
  isFull: boolean;
  onBeforeOpen: () => void;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [notifClosing, setNotifClosing] = React.useState(false);
  const [notifications, setNotifications] = React.useState<AppNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [markingAllRead, setMarkingAllRead] = React.useState(false);
  const [markingNormalId, setMarkingNormalId] = React.useState<string | null>(null);

  const bellTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const dropdownRef = React.useRef<HTMLDivElement | null>(null);
  const closeTimerRef = React.useRef<number | undefined>(undefined);

  const clearNotifTimer = React.useCallback(() => {
    if (closeTimerRef.current !== undefined) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = undefined;
    }
  }, []);

  React.useEffect(() => clearNotifTimer, [clearNotifTimer]);

  const closeNotif = React.useCallback(
    (restoreFocus = false) => {
      clearNotifTimer();
      const finishClose = () => {
        setNotifOpen(false);
        setNotifClosing(false);
        if (
          restoreFocus &&
          bellTriggerRef.current &&
          typeof bellTriggerRef.current.focus === "function" &&
          bellTriggerRef.current.isConnected
        ) {
          const el = bellTriggerRef.current;
          window.requestAnimationFrame(() => el.focus());
        }
      };

      if (!isFull) {
        finishClose();
        return;
      }

      setNotifClosing(true);
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = undefined;
        finishClose();
      }, 120);
    },
    [clearNotifTimer, isFull]
  );

  const closeNotifRef = React.useRef(closeNotif);
  React.useEffect(() => {
    closeNotifRef.current = closeNotif;
  });

  React.useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        !dropdownRef.current?.contains(target) &&
        !bellTriggerRef.current?.contains(target)
      ) {
        closeNotifRef.current(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeNotifRef.current(true);
      }
    };
    const onForceClose = () => {
      closeNotifRef.current(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mm:close-notifications", onForceClose);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mm:close-notifications", onForceClose);
    };
  }, [notifOpen]);

  const loadNotificationsFromServer = React.useCallback(async () => {
    if (!isAuthenticated || !isOnline || typeof fetch === "undefined") {
      return null;
    }
    try {
      const res = await fetch("/api/notifications", {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) return null;
      return (await res.json()) as {
        notifications?: AppNotificationItem[];
        unreadCount?: number;
      };
    } catch {
      return null;
    }
  }, [isAuthenticated, isOnline]);

  const applyNotificationsPayload = React.useCallback(
    (body: { notifications?: AppNotificationItem[]; unreadCount?: number } | null) => {
      if (!body) return;
      const nextList = body.notifications ?? [];
      const nextCount = body.unreadCount ?? 0;
      React.startTransition(() => {
        setNotifications((prev) =>
          prev.length === 0 && nextList.length === 0 ? prev : nextList
        );
        setUnreadCount((prev) => (prev === nextCount ? prev : nextCount));
      });
    },
    []
  );

  const refreshNotifications = React.useCallback(async () => {
    const body = await loadNotificationsFromServer();
    applyNotificationsPayload(body);
  }, [loadNotificationsFromServer, applyNotificationsPayload]);

  React.useEffect(() => {
    if (!isAuthenticated || !isOnline) return;
    let active = true;
    const syncInitial = async () => {
      const body = await loadNotificationsFromServer();
      if (!active) return;
      applyNotificationsPayload(body);
    };
    void syncInitial();
    const onRefresh = () => {
      void refreshNotifications();
    };
    window.addEventListener("mm:notifications-refresh", onRefresh);
    return () => {
      active = false;
      window.removeEventListener("mm:notifications-refresh", onRefresh);
    };
  }, [
    isAuthenticated,
    isOnline,
    loadNotificationsFromServer,
    applyNotificationsPayload,
    refreshNotifications,
  ]);

  const handleToggleNotifications = () => {
    if (notifOpen && !notifClosing) {
      closeNotif(true);
    } else {
      clearNotifTimer();
      setNotifClosing(false);
      setNotifOpen(true);
      void refreshNotifications();
      onBeforeOpen();
    }
  };

  const handleMarkNotificationRead = async (item: AppNotificationItem) => {
    const wasUnread = !item.read_at;
    if (wasUnread) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read_at: nowIso } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      try {
        await fetch("/api/notifications/read", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: item.id }),
        });
      } catch {
        // Keep optimistic UI read state
      }
    }
    setNotifOpen(false);
    if (item.link) {
      router.push(item.link);
    }
  };

  const handleMarkUnusualNormal = async (item: AppNotificationItem) => {
    setMarkingNormalId(item.id);
    const nowIso = new Date().toISOString();
    const wasUnread = !item.read_at;
    setNotifications((prev) =>
      prev.map((n) =>
        n.id === item.id
          ? { ...n, read_at: n.read_at ?? nowIso, unusual_alert_id: null }
          : n
      )
    );
    if (wasUnread) {
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }
    try {
      await fetch("/api/alerts/unusual/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          alertId: item.unusual_alert_id ?? undefined,
          notificationId: item.id,
          action: "normal",
        }),
      });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("mm:alerts-refresh"));
      }
    } catch {
      // Optimistic feedback state retained cleanly
    } finally {
      setMarkingNormalId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || markingAllRead) return;
    setMarkingAllRead(true);
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) => (n.read_at ? n : { ...n, read_at: nowIso }))
    );
    setUnreadCount(0);
    try {
      await fetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
    } catch {
      // Keep optimistic read state
    } finally {
      setMarkingAllRead(false);
    }
  };

  const dropdownEl = notifOpen ? (
    <div
      ref={dropdownRef}
      role="region"
      aria-label={t("topbar.notificationsLabel")}
      data-testid="notifications-dropdown"
      data-closing={notifClosing ? "true" : "false"}
      style={{ "--origin-x": "right", "--origin-y": "top" } as React.CSSProperties}
      className={cn(
        "card-soft-surface absolute top-13 z-50 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-card p-3.5 shadow-lg",
        !isOff && "mm-origin-menu",
        variant === "mobile" ? "right-3 top-14" : "right-0"
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-border pb-2">
        <p className="text-sm font-semibold text-foreground">
          {t("topbar.notificationsLabel")}
        </p>
        {unreadCount > 0 && (
          <button
            type="button"
            disabled={markingAllRead}
            onClick={() => void handleMarkAllRead()}
            className="min-h-8 cursor-pointer rounded-lg px-2 text-xs font-semibold text-primary hover:bg-muted disabled:opacity-50"
          >
            {t("topbar.markAllRead")}
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="py-2">
          <p className="text-sm font-semibold text-foreground">
            {t("topbar.notificationsEmptyTitle")}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t("topbar.notificationsEmptyBody")}
          </p>
        </div>
      ) : (
        <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
          {notifications.map((item, idx) => {
            const isUnread = !item.read_at;
            const showNormalAction =
              item.type === "unusual_spending" && Boolean(item.unusual_alert_id);
            return (
              <SwipeableNotificationItem
                key={item.id}
                item={item}
                isUnread={isUnread}
                showNormalAction={showNormalAction}
                markingNormal={markingNormalId === item.id}
                staggerIndex={idx}
                isOff={isOff}
                dismissLabel={t("motion.swipeDismissNotification")}
                normalLabel={t("alerts.thisIsNormalButton")}
                onRead={() => void handleMarkNotificationRead(item)}
                onNormal={() => void handleMarkUnusualNormal(item)}
              />
            );
          })}
        </ul>
      )}

      {isAuthenticated && (
        <div className="mt-2 border-t border-border pt-2">
          <Link
            href="/settings#notifications"
            prefetch={false}
            onClick={() => setNotifOpen(false)}
            className="flex min-h-9 items-center justify-between rounded-xl px-2 text-xs font-semibold text-primary hover:bg-muted"
          >
            <span>{t("topbar.notificationSettingsLink")}</span>
          </Link>
        </div>
      )}
    </div>
  ) : null;

  const bellButton = (
    <button
      ref={bellTriggerRef}
      type="button"
      aria-expanded={notifOpen}
      aria-label={
        unreadCount > 0
          ? t("topbar.notificationsCount", { count: unreadCount })
          : t("topbar.notificationsLabel")
      }
      onClick={handleToggleNotifications}
      className="hit-extend mm-squash-press relative flex size-11 cursor-pointer items-center justify-center rounded-full border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Bell className="size-4" aria-hidden="true" />
      {unreadCount > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
          {unreadCount}
        </span>
      )}
    </button>
  );

  if (variant === "mobile") {
    return (
      <>
        {bellButton}
        {dropdownEl}
      </>
    );
  }

  return (
    <div className="relative">
      {bellButton}
      {dropdownEl}
    </div>
  );
});

const MemoMainContent = React.memo(function MemoMainContent({
  isOnline,
  offlineBanner,
  deletionScheduledFor,
  deletionBannerText,
  deletionCancelLabel,
  deletionReviewLabel,
  cancellingDeletion,
  onCancelDeletion,
  wideLayout,
  children,
}: {
  isOnline: boolean;
  offlineBanner: string;
  deletionScheduledFor: string | null;
  deletionBannerText: string;
  deletionCancelLabel: string;
  deletionReviewLabel: string;
  cancellingDeletion: boolean;
  onCancelDeletion: () => void;
  wideLayout?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="no-scrollbar min-w-0 flex-1 pb-24 outline-none md:pb-8 lg:overflow-y-auto lg:overscroll-contain"
    >
      {!isOnline && (
        <div
          role="status"
          className="border-b border-warning/30 bg-warning-muted px-4 py-2 text-center text-xs font-medium text-warning"
        >
          {offlineBanner}
        </div>
      )}
      {deletionScheduledFor && (
        <div
          role="status"
          data-testid="deletion-grace-banner"
          className="flex flex-wrap items-center justify-center gap-2 border-b border-destructive/30 bg-expense-muted px-4 py-2.5 text-xs font-medium text-expense"
        >
          <span>{deletionBannerText}</span>
          <button
            type="button"
            disabled={cancellingDeletion}
            onClick={onCancelDeletion}
            data-testid="banner-cancel-deletion-btn"
            className="min-h-8 cursor-pointer rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60"
          >
            {deletionCancelLabel}
          </button>
          <Link
            href="/account#deletion"
            className="min-h-8 inline-flex items-center rounded-lg px-2 text-xs font-semibold underline"
          >
            {deletionReviewLabel}
          </Link>
        </div>
      )}
      <div
        className={cn(
          "mx-auto w-full px-3 py-4 sm:px-6 sm:py-6",
          wideLayout ? "max-w-[1360px]" : "max-w-4xl"
        )}
      >
        {children}
      </div>
    </main>
  );
});

interface MobileNavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (pathname: string) => boolean;
}

const MemoMobileBottomNav = React.memo(function MemoMobileBottomNav({
  mobileLabel,
  mobileQuickLinks,
  pathname,
  isAuthenticated,
  moreSheetOpen,
  moreLabel,
  moreTriggerRef,
  onPrefetch,
  onOpenMore,
}: {
  mobileLabel: string;
  mobileQuickLinks: MobileNavItem[];
  pathname: string;
  isAuthenticated: boolean;
  moreSheetOpen: boolean;
  moreLabel: string;
  moreTriggerRef: React.RefObject<HTMLButtonElement | null>;
  onPrefetch: (href: string) => void;
  onOpenMore: (el: HTMLButtonElement) => void;
}) {
  return (
    <nav
      aria-label={mobileLabel}
      className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-2 pt-2 md:hidden"
    >
      <div className="mx-auto flex max-w-lg items-center justify-around gap-1">
        {mobileQuickLinks.map((item) => {
          const active = item.match(pathname);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              onTouchStart={() => onPrefetch(item.href)}
              onFocus={() => onPrefetch(item.href)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl border px-1.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "border-primary/30 bg-accent font-semibold text-accent-foreground"
                  : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate">{item.label}</span>
            </Link>
          );
        })}

        {isAuthenticated && (
          <button
            ref={moreTriggerRef}
            type="button"
            aria-expanded={moreSheetOpen}
            onClick={(e) => onOpenMore(e.currentTarget)}
            className="mm-squash-press flex min-h-12 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl border border-transparent px-1.5 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LayoutGrid className="size-4 shrink-0" aria-hidden="true" />
            <span className="max-w-full truncate">{moreLabel}</span>
          </button>
        )}
      </div>
    </nav>
  );
});

const DesktopPlantIllustrationSlot = React.memo(function DesktopPlantIllustrationSlot({
  show,
}: {
  show: boolean;
}) {
  const isDesktop = useMediaMatches(1024, "(min-width: 1024px)", subscribeLgViewport);

  if (!show || !isDesktop) {
    return <div className="h-32 w-44" aria-hidden="true" />;
  }

  return (
    <div className="flex justify-center px-3 pb-2">
      <React.Suspense fallback={<div className="h-32 w-44" aria-hidden="true" />}>
        <PlantCoinsIllustrationLazy className="h-32 w-44" />
      </React.Suspense>
    </div>
  );
});

const DesktopClockBar = React.memo(function DesktopClockBar({
  timezone,
  bcp47,
}: {
  timezone: string;
  bcp47: string;
}) {
  const isDesktop = useMediaMatches(1024, "(min-width: 1024px)", subscribeLgViewport);
  const [nowTick, setNowTick] = React.useState<Date>(() => new Date());

  React.useEffect(() => {
    if (!isDesktop) return;
    const id = window.setInterval(() => setNowTick(new Date()), 20000);
    return () => window.clearInterval(id);
  }, [isDesktop]);

  if (!isDesktop) return null;

  const formattedDate = formatDateInTimezone(nowTick, timezone, bcp47, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const formattedWeekday = formatDateInTimezone(nowTick, timezone, bcp47, {
    weekday: "short",
  });
  const formattedTime = formatDateInTimezone(nowTick, timezone, bcp47, {
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <div className="hidden items-center gap-4 text-xs lg:flex">
      <div className="flex items-center gap-2 text-foreground">
        <Calendar
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <div className="leading-tight">
          <p suppressHydrationWarning className="font-medium tabular-nums">
            {formattedDate}
          </p>
          <p suppressHydrationWarning className="text-[11px] text-muted-foreground">
            {formattedWeekday}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-foreground tabular-nums">
        <Clock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span suppressHydrationWarning>{formattedTime}</span>
      </div>
    </div>
  );
});

const DesktopSearchForm = React.memo(function DesktopSearchForm({
  placeholder,
  ariaLabel,
}: {
  placeholder: string;
  ariaLabel: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [searchQuery, setSearchQuery] = React.useState(
    () => searchParams.get("q") ?? ""
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed) {
      router.push(`/history?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/history");
    }
  };

  return (
    <form
      role="search"
      onSubmit={handleSearchSubmit}
      className="relative w-full max-w-sm"
    >
      <Search
        className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        type="search"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="h-11 w-full rounded-full border border-border bg-background pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </form>
  );
});

function ComingSoonFeatureReader({
  onFeatureChange,
}: {
  onFeatureChange: (feature: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const feature = searchParams.get("feature");
  React.useEffect(() => {
    onFeatureChange(feature);
  }, [feature, onFeatureChange]);
  return null;
}

function AppShellInner({
  children,
  userId,
  userEmail,
  displayName,
  timezone,
  serverPalette,
  onSignOut,
  wideLayout = false,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme, palette, syncServerPalette, textSize, setTextSize } =
    useTheme();
  const { isOnline } = useSync();

  const { isOff, isFull } = useMotion();
  const accountStatus = useAccountStatus();
  const isComingSoonPath = pathname.startsWith("/coming-soon");
  const [comingSoonFeature, setComingSoonFeature] = React.useState<string | null>(null);
  const [cancellingDeletion, setCancellingDeletion] = React.useState(false);
  const activeFeature = isComingSoonPath ? comingSoonFeature : null;
  const isAuthenticated = Boolean(userId || userEmail);
  const effectiveTimezone = timezone ?? APP_CONFIG.defaultTimezone;

  React.useEffect(() => {
    if (isAuthenticated && serverPalette) {
      syncServerPalette(serverPalette);
    }
  }, [isAuthenticated, serverPalette, syncServerPalette]);

  // Prefetch top quick-nav routes quietly well after initial interactive settle
  React.useEffect(() => {
    if (!isAuthenticated || !isOnline || typeof router.prefetch !== "function") return;
    const priorityRoutes = ["/today", "/add", "/history"].filter((r) => r !== pathname);
    let cancelled = false;
    const timers: number[] = [];
    const startTimer = window.setTimeout(() => {
      priorityRoutes.forEach((route, idx) => {
        const t = window.setTimeout(() => {
          if (!cancelled && typeof router.prefetch === "function") {
            router.prefetch(route);
          }
        }, idx * 500);
        timers.push(t);
      });
    }, 4500);
    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [isAuthenticated, isOnline, pathname, router]);

  const handleIntentPrefetch = React.useCallback(
    (href: string) => {
      if (isAuthenticated && isOnline && typeof router.prefetch === "function") {
        router.prefetch(href);
      }
    },
    [isAuthenticated, isOnline, router]
  );

  const [userMenuOpen, setUserMenuOpen] = React.useState(false);
  const [userMenuClosing, setUserMenuClosing] = React.useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = React.useState(false);
  const [moreSheetClosing, setMoreSheetClosing] = React.useState(false);
  const [moreOrigin, setMoreOrigin] = React.useState<OriginPoint>({
    originX: "88%",
    originY: "92%",
  });
  const [tabletDrawerOpen, setTabletDrawerOpen] = React.useState(false);
  const [tabletDrawerClosing, setTabletDrawerClosing] = React.useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = React.useState(true);
  const isDesktopLg = useMediaMatches(1024, "(min-width: 1024px)", subscribeLgViewport);
  const isTabletMd = useMediaMatches(768, "(min-width: 768px)", subscribeMdViewport);

  const userMenuRef = React.useRef<HTMLDivElement | null>(null);
  const mobileActionsRef = React.useRef<HTMLDivElement | null>(null);
  const userMenuOpenRef = React.useRef(false);
  const lastUserTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const moreTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const tabletTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const closeTimersRef = React.useRef<Record<string, number>>({});

  React.useEffect(() => {
    userMenuOpenRef.current = userMenuOpen;
  }, [userMenuOpen]);

  const clearPanelTimer = React.useCallback((key: string) => {
    const id = closeTimersRef.current[key];
    if (id !== undefined) {
      window.clearTimeout(id);
      delete closeTimersRef.current[key];
    }
  }, []);

  const focusTrigger = React.useCallback((el: HTMLElement | null) => {
    if (el && typeof el.focus === "function" && el.isConnected) {
      window.requestAnimationFrame(() => el.focus());
    }
  }, []);

  const closePanel = (key: "user" | "more" | "drawer", restoreFocus = false) => {
    clearPanelTimer(key);
    const finishClose = () => {
      if (key === "user") {
        setUserMenuOpen(false);
        setUserMenuClosing(false);
        if (restoreFocus) focusTrigger(lastUserTriggerRef.current);
      } else if (key === "more") {
        setMoreSheetOpen(false);
        setMoreSheetClosing(false);
        if (restoreFocus) focusTrigger(moreTriggerRef.current);
      } else {
        setTabletDrawerOpen(false);
        setTabletDrawerClosing(false);
        if (restoreFocus) focusTrigger(tabletTriggerRef.current);
      }
    };

    if (!isFull) {
      finishClose();
      return;
    }

    if (key === "user") setUserMenuClosing(true);
    else if (key === "more") setMoreSheetClosing(true);
    else setTabletDrawerClosing(true);

    closeTimersRef.current[key] = window.setTimeout(finishClose, 120);
  };

  const closeUserMenu = (restoreFocus = false) => closePanel("user", restoreFocus);
  const closeMoreSheet = (restoreFocus = false) => closePanel("more", restoreFocus);
  const closeTabletDrawer = (restoreFocus = false) =>
    closePanel("drawer", restoreFocus);

  const closePanelRef = React.useRef(closePanel);
  React.useEffect(() => {
    closePanelRef.current = closePanel;
  });

  const handleBeforeOpenNotifications = React.useCallback(() => {
    if (userMenuOpenRef.current) {
      closePanelRef.current("user", false);
    }
  }, []);

  React.useEffect(() => {
    const timers = closeTimersRef.current;
    return () => {
      for (const k of Object.keys(timers)) {
        window.clearTimeout(timers[k]);
      }
    };
  }, []);

  React.useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        userMenuOpen &&
        !userMenuRef.current?.contains(target) &&
        !mobileActionsRef.current?.contains(target)
      ) {
        closePanelRef.current("user", false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (userMenuOpen) closePanelRef.current("user", true);
        if (moreSheetOpen) closePanelRef.current("more", true);
        if (tabletDrawerOpen) closePanelRef.current("drawer", true);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [userMenuOpen, moreSheetOpen, tabletDrawerOpen]);

  const handleDefaultSignOut = async () => {
    setUserMenuOpen(false);
    setMoreSheetOpen(false);
    if (onSignOut) {
      onSignOut();
      return;
    }
    const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  const effectiveDisplayName = accountStatus.displayName ?? displayName;
  const effectiveAvatarUrl = accountStatus.avatarUrl;
  const deletionScheduledFor = accountStatus.deletionScheduledFor;
  const isOwner = accountStatus.isOwner;

  const { name: resolvedDisplayName, initials } = deriveDisplayNameAndInitials(
    effectiveDisplayName,
    userEmail
  );

  const handleCancelDeletionBanner = React.useCallback(async () => {
    setCancellingDeletion(true);
    try {
      const res = await fetch("/api/account/delete", { method: "DELETE" });
      if (res.ok) {
        accountStatus.updateAccountStatus({ deletionScheduledFor: null });
      }
    } finally {
      setCancellingDeletion(false);
    }
  }, [accountStatus]);

  const handleToggleUserMenu = (triggerEl?: HTMLButtonElement | null) => {
    if (triggerEl) lastUserTriggerRef.current = triggerEl;
    if (userMenuOpen && !userMenuClosing) {
      closeUserMenu(true);
    } else {
      clearPanelTimer("user");
      setUserMenuClosing(false);
      setUserMenuOpen(true);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("mm:close-notifications"));
      }
    }
  };

  const needFullNav =
    !isAuthenticated || isDesktopLg || tabletDrawerOpen || moreSheetOpen;

  const sidebarItems: SidebarNavItem[] = React.useMemo(
    () =>
      !needFullNav
        ? []
        : isAuthenticated
          ? [
              {
                id: "dashboard",
                href: "/",
                label: t("nav.dashboard"),
                icon: LayoutDashboard,
                match: (p) => p === "/",
              },
              {
                id: "transactions",
                href: "/history",
                label: t("nav.transactions"),
                icon: ArrowLeftRight,
                match: (p) => p.startsWith("/history"),
              },
              {
                id: "budget",
                href: "/budget",
                label: t("nav.budget"),
                icon: PieChart,
                match: (p) => p.startsWith("/budget"),
              },
              {
                id: "goals",
                href: "/goals",
                label: t("nav.goals"),
                icon: Target,
                match: (p) => p.startsWith("/goals"),
              },
              {
                id: "balance",
                href: "/balance",
                label: t("nav.balance"),
                icon: Wallet,
                match: (p) => p.startsWith("/balance"),
              },
              {
                id: "dues",
                href: "/dues",
                label: t("nav.dues"),
                icon: Landmark,
                match: (p) => p.startsWith("/dues"),
              },
              {
                id: "analytics",
                href: "/analytics",
                label: t("nav.analytics"),
                icon: BarChart3,
                match: (p) => p.startsWith("/analytics"),
              },
              {
                id: "calendar",
                href: "/calendar",
                label: t("nav.calendar"),
                icon: Calendar,
                match: (p) => p.startsWith("/calendar"),
              },
              {
                id: "reports",
                href: "/reports",
                label: t("nav.reports"),
                icon: FileText,
                match: (p) => p.startsWith("/reports"),
              },
              {
                id: "categories",
                href: "/settings#categories",
                label: t("nav.categories"),
                icon: LayoutGrid,
                match: () => false,
              },
              {
                id: "settings",
                href: "/settings",
                label: t("nav.settings"),
                icon: Settings,
                match: (p) => p.startsWith("/settings"),
              },
              {
                id: "security",
                href: "/security",
                label: t("nav.security"),
                icon: Lock,
                match: (p) => p.startsWith("/security"),
              },
              {
                id: "household",
                href: "/household",
                label: t("nav.household"),
                icon: Users,
                match: (p) => p.startsWith("/household"),
              },
              {
                id: "account",
                href: "/account",
                label: t("nav.account"),
                icon: UserCog,
                match: (p) => p.startsWith("/account"),
              },
              ...(isOwner
                ? [
                    {
                      id: "admin",
                      href: "/admin",
                      label: t("nav.admin"),
                      icon: Activity,
                      match: (p: string) => p.startsWith("/admin"),
                    },
                  ]
                : []),
              {
                id: "help",
                href: "/help",
                label: t("nav.helpSupport"),
                icon: HelpCircle,
                match: (p) => p.startsWith("/help"),
              },
            ]
          : [
              {
                id: "home",
                href: "/",
                label: t("nav.home"),
                icon: Home,
                match: (p) => p === "/",
              },
              {
                id: "help",
                href: "/help",
                label: t("nav.helpSupport"),
                icon: HelpCircle,
                match: (p) => p.startsWith("/help"),
              },
              {
                id: "privacy",
                href: "/privacy",
                label: t("nav.privacy"),
                icon: ShieldCheck,
                match: (p) => p.startsWith("/privacy"),
              },
              {
                id: "terms",
                href: "/terms",
                label: t("nav.terms"),
                icon: FileText,
                match: (p) => p.startsWith("/terms"),
              },
              {
                id: "login",
                href: "/login",
                label: t("auth.signInButton"),
                icon: LogIn,
                match: (p) => p.startsWith("/login") || p.startsWith("/signup"),
              },
            ],
    [needFullNav, isAuthenticated, isOwner, t]
  );

  const mobileQuickLinks = React.useMemo<MobileNavItem[]>(
    () =>
      isAuthenticated
        ? [
            {
              href: "/today",
              label: t("nav.today"),
              icon: CalendarDays,
              match: (p: string) => p.startsWith("/today"),
            },
            {
              href: "/add",
              label: t("nav.add"),
              icon: PlusCircle,
              match: (p: string) => p.startsWith("/add"),
            },
            {
              href: "/history",
              label: t("nav.history"),
              icon: History,
              match: (p: string) => p.startsWith("/history"),
            },
          ]
        : sidebarItems
            .filter((i) => i.id !== "terms")
            .map((i) => ({
              href: i.href,
              label: i.label,
              icon: i.icon,
              match: (p: string) => i.match(p, activeFeature),
            })),
    [isAuthenticated, sidebarItems, activeFeature, t]
  );

  const handleOpenMoreSheet = React.useCallback(
    (triggerEl: HTMLButtonElement) => {
      clearPanelTimer("more");
      setMoreSheetClosing(false);
      const r = getElementRectSnapshot(triggerEl);
      if (r) setMoreOrigin(computeOriginFromRect(r));
      setMoreSheetOpen(true);
    },
    [clearPanelTimer]
  );

  const cycleTheme = () => {
    const order: ThemePreference[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(theme) + 1) % order.length];
    setTheme(next);
  };

  const togglePalette = () => {
    const next: ThemePalette = palette === "green" ? "gold" : "green";
    void import("@/lib/offline/palette-sync").then(({ savePaletteOfflineFirst }) =>
      savePaletteOfflineFirst({ userId, palette: next, isOnline })
    );
  };

  const cycleTextSize = () => {
    const order: TextSizePreference[] = ["normal", "large", "xl"];
    const next = order[(order.indexOf(textSize) + 1) % order.length];
    setTextSize(next);
  };

  const bcp47 = LOCALE_LABELS[locale].bcp47;

  const ThemeIcon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;

  const renderSidebarNavContent = (variant: "desktop" | "tablet") => {
    const onNavigate =
      variant === "tablet" ? () => closePanel("drawer", false) : undefined;
    const onClose = () => {
      if (variant === "tablet") closePanel("drawer", true);
      else setDesktopSidebarOpen(false);
    };
    return (
      <div className="flex h-full min-h-0 flex-col">
        {/* Pinned Sidebar Header + Close Action Button */}
        <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-5 pb-3">
          <Link
            href="/"
            prefetch={false}
            onClick={onNavigate}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandLogoMark className="size-9 shrink-0" />
            <span className="min-w-0">
              <span className="block whitespace-nowrap text-[15px] font-bold tracking-tight text-foreground">
                {APP_CONFIG.name}
              </span>
            </span>
          </Link>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("nav.closeSidebar")}
            title={t("nav.closeSidebar")}
            autoFocus={variant === "tablet"}
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PanelLeftClose className="hidden size-4 lg:block" aria-hidden="true" />
            <X className="size-4 lg:hidden" aria-hidden="true" />
          </button>
        </div>

        {/* Independent Scrollable Nav Region (no scrollbar track, shows down-arrow indicator if overflowed) */}
        <SidebarScrollArea scrollMoreLabel={t("nav.scrollMoreBelow")}>
          <nav aria-label={t("nav.mainLabel")} className="space-y-1">
            {sidebarItems.map((item) => {
              const active = item.match(pathname, activeFeature);
              const Icon = item.icon;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  prefetch={false}
                  onMouseEnter={() => handleIntentPrefetch(item.href)}
                  onFocus={() => handleIntentPrefetch(item.href)}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-accent font-semibold text-accent-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {isAuthenticated && (
            <div className="border-t border-border pt-3">
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("nav.more")}
              </p>
              <div className="space-y-1">
                {[
                  { href: "/today", label: t("nav.today"), icon: CalendarDays },
                  { href: "/add", label: t("nav.add"), icon: PlusCircle },
                  { href: "/recurring", label: t("nav.recurring"), icon: Repeat },
                  { href: "/install", label: t("nav.installApp"), icon: Smartphone },
                ].map((sub) => {
                  const Icon = sub.icon;
                  const active = pathname.startsWith(sub.href);
                  return (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      prefetch={false}
                      onClick={onNavigate}
                      className={cn(
                        "flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "bg-accent font-semibold text-accent-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{sub.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </SidebarScrollArea>

        {/* Complete Bottom Money Plant Showcase + Footer Bar */}
        <div className="shrink-0 pt-2">
          <DesktopPlantIllustrationSlot show={variant === "desktop"} />
          <div className="flex items-center justify-between gap-2 bg-primary px-4 py-2.5 text-primary-foreground">
            <button
              type="button"
              onClick={() => setMoreSheetOpen(true)}
              aria-label={t("nav.allNavigation")}
              title={t("nav.allNavigation")}
              className="flex size-11 cursor-pointer items-center justify-center rounded-xl text-primary-foreground hover:bg-primary-foreground/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground"
            >
              <LayoutGrid className="size-4" aria-hidden="true" />
            </button>
            {isAuthenticated && <SyncPill compact />}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-dvh w-full bg-frame text-foreground lg:p-3 xl:p-4">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-xl focus:bg-primary focus:px-4 focus:text-xs focus:font-semibold focus:text-primary-foreground focus:shadow-lg"
      >
        {t("common.skipToMain")}
      </a>
      <div className="mx-auto flex min-h-dvh w-full flex-col bg-background lg:h-[calc(100dvh-1.5rem)] xl:h-[calc(100dvh-2rem)] lg:max-w-[1440px] lg:flex-row lg:overflow-hidden lg:rounded-[24px] lg:border lg:border-border lg:shadow-sm">
        {/* Desktop Persistent/Collapsible Left Sidebar (1024px+) */}
        <aside
          className={cn(
            desktopSidebarOpen
              ? "hidden lg:flex lg:h-full lg:w-64 lg:shrink-0 lg:flex-col lg:overflow-hidden lg:border-r lg:border-border lg:bg-card xl:w-[272px]"
              : "hidden"
          )}
        >
          {isDesktopLg ? renderSidebarNavContent("desktop") : null}
        </aside>

        {/* Main Shell Area */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Desktop / Tablet Top Bar */}
          <header className="hidden h-[72px] shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-5 md:flex lg:px-6">
            {isTabletMd && (
              <>
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {/* Tablet Sidebar Collapsible Button (768px - 1023px) */}
                  <button
                    ref={tabletTriggerRef}
                    type="button"
                    onClick={() => {
                      clearPanelTimer("drawer");
                      setTabletDrawerClosing(false);
                      setTabletDrawerOpen(true);
                    }}
                    aria-label={t("common.openMenu")}
                    className="mm-squash-press flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
                  >
                    <LayoutGrid className="size-5" aria-hidden="true" />
                  </button>

                  {/* Desktop Sidebar Re-open Button when Collapsed */}
                  {!desktopSidebarOpen && (
                    <button
                      type="button"
                      onClick={() => setDesktopSidebarOpen(true)}
                      aria-label={t("nav.openSidebar")}
                      title={t("nav.openSidebar")}
                      className="hidden size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex"
                    >
                      <PanelLeftOpen className="size-5" aria-hidden="true" />
                    </button>
                  )}

                  {isAuthenticated ? (
                    <React.Suspense
                      fallback={
                        <div
                          className="h-11 w-full max-w-sm rounded-full border border-border bg-background"
                          aria-hidden="true"
                        />
                      }
                    >
                      <DesktopSearchForm
                        placeholder={t("topbar.searchPlaceholder")}
                        ariaLabel={t("topbar.searchLabel")}
                      />
                    </React.Suspense>
                  ) : (
                    <div className="flex items-center gap-2">
                      <BrandLogoMark className="size-8" />
                      <span className="text-sm font-bold">{APP_CONFIG.name}</span>
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-3 lg:gap-4">
                  {/* Date + Weekday + Live Time (desktop >= 1024px only) */}
                  <DesktopClockBar timezone={effectiveTimezone} bcp47={bcp47} />

                  {/* Notification Bell Dropdown */}
                  <NotificationBellMenu
                    variant="desktop"
                    isAuthenticated={isAuthenticated}
                    isOnline={isOnline}
                    isOff={isOff}
                    isFull={isFull}
                    onBeforeOpen={handleBeforeOpenNotifications}
                  />

                  {/* User Avatar & Dropdown */}
                  <div ref={userMenuRef} className="relative">
                    <button
                      type="button"
                      aria-expanded={userMenuOpen}
                      aria-label={t("topbar.userMenuLabel")}
                      onClick={(e) => handleToggleUserMenu(e.currentTarget)}
                      className="mm-squash-press flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-background py-1 pl-1.5 pr-3 text-left text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-xs font-bold text-primary-foreground">
                        {isAuthenticated && effectiveAvatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={effectiveAvatarUrl}
                            alt=""
                            width={32}
                            height={32}
                            className="size-8 rounded-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : isAuthenticated ? (
                          initials
                        ) : (
                          "MM"
                        )}
                      </span>
                      <span className="max-w-32 truncate text-xs font-semibold text-foreground">
                        {isAuthenticated
                          ? (resolvedDisplayName ?? userEmail ?? t("topbar.guestUser"))
                          : t("topbar.guestUser")}
                      </span>
                      <ChevronDown
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </button>

                    {userMenuOpen && (
                      <div
                        role="menu"
                        aria-label={t("topbar.userMenuLabel")}
                        data-testid="user-menu-dropdown"
                        data-closing={userMenuClosing ? "true" : "false"}
                        style={
                          {
                            "--origin-x": "right",
                            "--origin-y": "top",
                          } as React.CSSProperties
                        }
                        className={cn(
                          "card-soft-surface absolute right-0 top-13 z-50 w-64 space-y-2 rounded-2xl bg-card p-3 shadow-lg",
                          !isOff && "mm-origin-menu"
                        )}
                      >
                        {isAuthenticated && userEmail && (
                          <div className="border-b border-border px-2 pb-2">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {resolvedDisplayName ?? userEmail}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {userEmail}
                            </p>
                          </div>
                        )}

                        <div className="space-y-1">
                          <label htmlFor="desktop-locale-select" className="sr-only">
                            {t("common.language")}
                          </label>
                          <select
                            id="desktop-locale-select"
                            value={locale}
                            onChange={(e) => setLocale(e.target.value as AppLocale)}
                            className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {SUPPORTED_LOCALES.map((code) => (
                              <option key={code} value={code}>
                                {LOCALE_LABELS[code].nativeName}
                              </option>
                            ))}
                          </select>

                          <div className="grid grid-cols-3 gap-1 pt-1">
                            <button
                              type="button"
                              onClick={cycleTheme}
                              aria-label={`${t("common.theme")}: ${theme}`}
                              className="mm-squash-press flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-background px-2 text-xs hover:bg-muted"
                            >
                              <span
                                key={theme}
                                className={!isOff ? "mm-icon-morph" : undefined}
                              >
                                <ThemeIcon className="size-3.5" aria-hidden="true" />
                              </span>
                              <span className="truncate capitalize">{theme}</span>
                            </button>
                            <button
                              type="button"
                              onClick={togglePalette}
                              aria-label={`${t("common.palette")}: ${palette}`}
                              className="mm-squash-press flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-2 text-xs font-medium hover:bg-muted"
                            >
                              <span
                                key={palette}
                                className={cn(
                                  "size-2.5 shrink-0 rounded-full",
                                  !isOff && "mm-icon-morph",
                                  palette === "gold"
                                    ? "swatch-gold-dot"
                                    : "swatch-green-dot"
                                )}
                                aria-hidden="true"
                              />
                              {t(`common.palettes.${palette}`)}
                            </button>
                            <button
                              type="button"
                              onClick={cycleTextSize}
                              aria-label={t("common.textSizeLabel", {
                                size: t(`common.textSizes.${textSize}`),
                              })}
                              className="mm-squash-press flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-background px-2 text-xs hover:bg-muted"
                            >
                              <span
                                key={textSize}
                                className={!isOff ? "mm-icon-morph" : undefined}
                              >
                                <Type className="size-3.5" aria-hidden="true" />
                              </span>
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1 border-t border-border pt-2">
                          {isAuthenticated && (
                            <Link
                              href="/account"
                              prefetch={false}
                              onClick={() => setUserMenuOpen(false)}
                              className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                            >
                              <UserCog
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span>{t("nav.account")}</span>
                            </Link>
                          )}
                          {isAuthenticated && isOwner && (
                            <Link
                              href="/admin"
                              prefetch={false}
                              onClick={() => setUserMenuOpen(false)}
                              className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                            >
                              <Activity
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span>{t("nav.admin")}</span>
                            </Link>
                          )}
                          {isAuthenticated && (
                            <Link
                              href="/settings"
                              prefetch={false}
                              onClick={() => setUserMenuOpen(false)}
                              className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                            >
                              <Settings
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span>{t("nav.settings")}</span>
                            </Link>
                          )}
                          <Link
                            href="/privacy"
                            prefetch={false}
                            onClick={() => setUserMenuOpen(false)}
                            className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                          >
                            <ShieldCheck
                              className="size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span>{t("nav.privacy")}</span>
                          </Link>
                          <Link
                            href="/terms"
                            prefetch={false}
                            onClick={() => setUserMenuOpen(false)}
                            className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                          >
                            <FileText
                              className="size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span>{t("nav.terms")}</span>
                          </Link>
                          <Link
                            href="/help"
                            prefetch={false}
                            onClick={() => setUserMenuOpen(false)}
                            className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                          >
                            <HelpCircle
                              className="size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span>{t("nav.helpSupport")}</span>
                          </Link>
                          {isAuthenticated ? (
                            <button
                              type="button"
                              onClick={() => void handleDefaultSignOut()}
                              className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-expense hover:bg-expense-muted"
                            >
                              <LogOut className="size-4" aria-hidden="true" />
                              <span>{t("common.signOut")}</span>
                            </button>
                          ) : (
                            <Link
                              href="/login"
                              onClick={() => setUserMenuOpen(false)}
                              className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-primary hover:bg-accent"
                            >
                              <LogIn className="size-4" aria-hidden="true" />
                              <span>{t("auth.signInButton")}</span>
                            </Link>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </header>

          {/* Compact Mobile Top Header (360px: logo, bell, avatar) */}
          <header
            ref={mobileActionsRef}
            className="pt-safe sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-border bg-card px-3 py-2 md:hidden"
          >
            <Link
              href="/"
              prefetch={false}
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-xl px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BrandLogoMark className="size-8 shrink-0" />
              <span className="truncate text-sm font-bold tracking-tight text-foreground">
                {APP_CONFIG.name}
              </span>
            </Link>

            <div className="flex shrink-0 items-center gap-1.5">
              {!isTabletMd && (
                <NotificationBellMenu
                  variant="mobile"
                  isAuthenticated={isAuthenticated}
                  isOnline={isOnline}
                  isOff={isOff}
                  isFull={isFull}
                  onBeforeOpen={handleBeforeOpenNotifications}
                />
              )}

              <button
                type="button"
                aria-expanded={userMenuOpen}
                aria-label={t("topbar.userMenuLabel")}
                onClick={(e) => handleToggleUserMenu(e.currentTarget)}
                className="mm-squash-press flex size-11 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-primary text-xs font-bold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {isAuthenticated && effectiveAvatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={effectiveAvatarUrl}
                    alt=""
                    width={44}
                    height={44}
                    className="size-11 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : isAuthenticated ? (
                  initials
                ) : (
                  "MM"
                )}
              </button>
            </div>

            {userMenuOpen && (
              <div
                role="menu"
                aria-label={t("topbar.userMenuLabel")}
                data-testid="mobile-user-menu-dropdown"
                data-closing={userMenuClosing ? "true" : "false"}
                style={
                  { "--origin-x": "right", "--origin-y": "top" } as React.CSSProperties
                }
                className={cn(
                  "card-soft-surface absolute right-3 top-14 z-50 w-64 space-y-2 rounded-2xl bg-card p-3 shadow-lg",
                  !isOff && "mm-origin-menu"
                )}
              >
                <div className="space-y-1">
                  <label htmlFor="mobile-locale-select" className="sr-only">
                    {t("common.language")}
                  </label>
                  <select
                    id="mobile-locale-select"
                    value={locale}
                    onChange={(e) => setLocale(e.target.value as AppLocale)}
                    className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-xs text-foreground"
                  >
                    {SUPPORTED_LOCALES.map((code) => (
                      <option key={code} value={code}>
                        {LOCALE_LABELS[code].nativeName}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={cycleTheme}
                      aria-label={`${t("common.theme")}: ${theme}`}
                      className="mm-squash-press flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-background px-2 text-xs font-medium"
                    >
                      <span
                        key={theme}
                        className={!isOff ? "mm-icon-morph" : undefined}
                      >
                        <ThemeIcon className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="capitalize">{theme}</span>
                    </button>
                    <button
                      type="button"
                      onClick={togglePalette}
                      aria-label={`${t("common.palette")}: ${palette}`}
                      className="mm-squash-press flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-2 text-xs font-medium"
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
                <div className="space-y-1 border-t border-border pt-2">
                  {isAuthenticated && (
                    <Link
                      href="/account"
                      prefetch={false}
                      onClick={() => setUserMenuOpen(false)}
                      className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium hover:bg-muted"
                    >
                      <UserCog className="size-4" aria-hidden="true" />
                      <span>{t("nav.account")}</span>
                    </Link>
                  )}
                  {isAuthenticated && isOwner && (
                    <Link
                      href="/admin"
                      prefetch={false}
                      onClick={() => setUserMenuOpen(false)}
                      className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium hover:bg-muted"
                    >
                      <Activity className="size-4" aria-hidden="true" />
                      <span>{t("nav.admin")}</span>
                    </Link>
                  )}
                  {isAuthenticated && (
                    <Link
                      href="/settings"
                      prefetch={false}
                      onClick={() => setUserMenuOpen(false)}
                      className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium hover:bg-muted"
                    >
                      <Settings className="size-4" aria-hidden="true" />
                      <span>{t("nav.settings")}</span>
                    </Link>
                  )}
                  <Link
                    href="/privacy"
                    prefetch={false}
                    onClick={() => setUserMenuOpen(false)}
                    className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium hover:bg-muted"
                  >
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    <span>{t("nav.privacy")}</span>
                  </Link>
                  <Link
                    href="/terms"
                    prefetch={false}
                    onClick={() => setUserMenuOpen(false)}
                    className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium hover:bg-muted"
                  >
                    <FileText className="size-4" aria-hidden="true" />
                    <span>{t("nav.terms")}</span>
                  </Link>
                  <Link
                    href="/help"
                    prefetch={false}
                    onClick={() => setUserMenuOpen(false)}
                    className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium hover:bg-muted"
                  >
                    <HelpCircle className="size-4" aria-hidden="true" />
                    <span>{t("nav.helpSupport")}</span>
                  </Link>
                  {isAuthenticated ? (
                    <button
                      type="button"
                      onClick={() => void handleDefaultSignOut()}
                      className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-expense hover:bg-expense-muted"
                    >
                      <LogOut className="size-4" aria-hidden="true" />
                      <span>{t("common.signOut")}</span>
                    </button>
                  ) : (
                    <Link
                      href="/login"
                      prefetch={false}
                      onClick={() => setUserMenuOpen(false)}
                      className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-primary hover:bg-accent"
                    >
                      <LogIn className="size-4" aria-hidden="true" />
                      <span>{t("auth.signInButton")}</span>
                    </Link>
                  )}
                </div>
              </div>
            )}
          </header>

          {/* Main Workspace Content (memoized so topbar/bell updates never reconcile page trees) */}
          <MemoMainContent
            isOnline={isOnline}
            offlineBanner={t("common.offlineBanner")}
            deletionScheduledFor={isAuthenticated ? deletionScheduledFor : null}
            deletionBannerText={
              deletionScheduledFor
                ? t("account.deletionBanner", {
                    date: deletionScheduledFor.slice(0, 10),
                  })
                : ""
            }
            deletionCancelLabel={t("account.cancelDeletionButton")}
            deletionReviewLabel={t("account.viewDeletionLink")}
            cancellingDeletion={cancellingDeletion}
            onCancelDeletion={() => void handleCancelDeletionBanner()}
            wideLayout={wideLayout}
          >
            {children}
          </MemoMainContent>
        </div>

        {/* Tablet Collapsible Sidebar Drawer */}
        {tabletDrawerOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("nav.mainLabel")}
            className="fixed inset-0 z-50 flex bg-black/50 lg:hidden"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeTabletDrawer(true);
            }}
          >
            <div
              data-closing={tabletDrawerClosing ? "true" : "false"}
              className={cn(
                "h-full w-68 overflow-hidden border-r border-border bg-card shadow-2xl",
                !isOff && "mm-origin-drawer"
              )}
            >
              {renderSidebarNavContent("tablet")}
            </div>
          </div>
        )}

        {/* Mobile "More" Full Menu Bottom Sheet */}
        {moreSheetOpen && (
          <React.Suspense fallback={null}>
            <MoreSheetPanelLazy
              open={moreSheetOpen}
              closing={moreSheetClosing}
              isOff={isOff}
              isFull={isFull}
              origin={moreOrigin}
              pathname={pathname}
              activeFeature={activeFeature}
              isAuthenticated={isAuthenticated}
              sidebarItems={sidebarItems}
              locale={locale}
              theme={theme}
              palette={palette}
              ThemeIcon={ThemeIcon}
              onChangeLocale={(next) => setLocale(next)}
              onCycleTheme={cycleTheme}
              onTogglePalette={togglePalette}
              onClose={closeMoreSheet}
              onDismissComplete={() => setMoreSheetOpen(false)}
            />
          </React.Suspense>
        )}

        {/* Mobile Bottom Navigation Bar (memoized against topbar state updates) */}
        <MemoMobileBottomNav
          mobileLabel={t("nav.mobileLabel")}
          mobileQuickLinks={mobileQuickLinks}
          pathname={pathname}
          isAuthenticated={isAuthenticated}
          moreSheetOpen={moreSheetOpen}
          moreLabel={t("nav.more")}
          moreTriggerRef={moreTriggerRef}
          onPrefetch={handleIntentPrefetch}
          onOpenMore={handleOpenMoreSheet}
        />
        {isComingSoonPath && (
          <React.Suspense fallback={null}>
            <ComingSoonFeatureReader onFeatureChange={setComingSoonFeature} />
          </React.Suspense>
        )}
      </div>
    </div>
  );
}

export function AppShell(props: AppShellProps) {
  const lockInitial = useAppLockInitial();
  const isAuth = Boolean(props.userId || props.userEmail);

  return (
    <SyncProvider userId={props.userId ?? null}>
      <AppLockGate
        isAuthenticated={isAuth}
        initialLocked={lockInitial.initialLocked}
        appLockEnabled={lockInitial.appLockEnabled}
        biometricEnabled={lockInitial.biometricEnabled}
        timeoutSeconds={lockInitial.timeoutSeconds}
        userEmail={props.userEmail}
      >
        <AppShellInner {...props} />
      </AppLockGate>
    </SyncProvider>
  );
}
