"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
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
  Users,
  Wallet,
  WifiOff,
  X,
} from "lucide-react";
import { APP_CONFIG, SUPPORTED_LOCALES, type AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n";
import { formatDateInTimezone } from "@/lib/datetime/timezone";
import { deriveDisplayNameAndInitials } from "@/lib/dashboard/aggregations";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  useTheme,
  type TextSizePreference,
  type ThemePalette,
  type ThemePreference,
} from "@/components/providers/theme-provider";
import { savePaletteOfflineFirst } from "@/lib/offline/palette-sync";
import { SyncProvider, useSync } from "@/components/providers/sync-provider";
import { useAppLockInitial } from "@/components/security/app-lock-context";
import { AppLockGate } from "@/components/security/app-lock-gate";
import {
  BrandLogoMark,
  PlantCoinsIllustration,
} from "@/components/illustrations/moneymate-illustrations";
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

interface SidebarNavItem {
  id: string;
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (pathname: string, feature: string | null) => boolean;
}

const emptySubscribe = () => () => {};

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
    if (!el) return;
    const more = el.scrollHeight - el.scrollTop - el.clientHeight > 8;
    setHasMoreBelow(more);
  }, []);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const rafId = window.requestAnimationFrame(checkScroll);
    el.addEventListener("scroll", checkScroll, { passive: true });
    window.addEventListener("resize", checkScroll);

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(checkScroll) : null;
    observer?.observe(el);

    return () => {
      window.cancelAnimationFrame(rafId);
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
  const searchParams = useSearchParams();
  const router = useRouter();
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme, palette, syncServerPalette, textSize, setTextSize } =
    useTheme();
  const { isOnline } = useSync();

  const activeFeature = searchParams.get("feature");
  const isAuthenticated = Boolean(userId || userEmail);
  const effectiveTimezone = timezone ?? APP_CONFIG.defaultTimezone;

  React.useEffect(() => {
    if (isAuthenticated && serverPalette) {
      syncServerPalette(serverPalette);
    }
  }, [isAuthenticated, serverPalette, syncServerPalette]);

  const isClient = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [nowTick, setNowTick] = React.useState<Date>(() => new Date());
  React.useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 20000);
    return () => window.clearInterval(id);
  }, []);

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

  const [searchQuery, setSearchQuery] = React.useState(
    () => searchParams.get("q") ?? ""
  );
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [userMenuOpen, setUserMenuOpen] = React.useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = React.useState(false);
  const [tabletDrawerOpen, setTabletDrawerOpen] = React.useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = React.useState(true);
  const [notifications, setNotifications] = React.useState<AppNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [markingAllRead, setMarkingAllRead] = React.useState(false);
  const [markingNormalId, setMarkingNormalId] = React.useState<string | null>(null);

  const notifRef = React.useRef<HTMLDivElement | null>(null);
  const userMenuRef = React.useRef<HTMLDivElement | null>(null);
  const mobileActionsRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        !notifRef.current?.contains(target) &&
        !mobileActionsRef.current?.contains(target)
      ) {
        setNotifOpen(false);
      }
      if (
        !userMenuRef.current?.contains(target) &&
        !mobileActionsRef.current?.contains(target)
      ) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNotifOpen(false);
        setUserMenuOpen(false);
        setMoreSheetOpen(false);
        setTabletDrawerOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const handleDefaultSignOut = async () => {
    setUserMenuOpen(false);
    setMoreSheetOpen(false);
    if (onSignOut) {
      onSignOut();
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed) {
      router.push(`/history?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/history");
    }
  };

  const { name: resolvedDisplayName, initials } = deriveDisplayNameAndInitials(
    displayName,
    userEmail
  );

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

  const refreshNotifications = React.useCallback(async () => {
    const body = await loadNotificationsFromServer();
    if (!body) return;
    setNotifications(body.notifications ?? []);
    setUnreadCount(body.unreadCount ?? 0);
  }, [loadNotificationsFromServer]);

  React.useEffect(() => {
    if (!isAuthenticated || !isOnline) return;
    let active = true;
    const syncInitial = async () => {
      const body = await loadNotificationsFromServer();
      if (!active || !body) return;
      setNotifications(body.notifications ?? []);
      setUnreadCount(body.unreadCount ?? 0);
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
  }, [isAuthenticated, isOnline, loadNotificationsFromServer, refreshNotifications]);

  const handleToggleNotifications = () => {
    setNotifOpen((prev) => {
      const next = !prev;
      if (next) {
        void refreshNotifications();
      }
      return next;
    });
    setUserMenuOpen(false);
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

  const notificationCount = unreadCount;

  const renderNotificationDropdown = (positionClassName: string) => (
    <div
      role="region"
      aria-label={t("topbar.notificationsLabel")}
      data-testid="notifications-dropdown"
      className={cn(
        "card-soft-surface absolute top-13 z-50 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-card p-3.5 shadow-lg",
        positionClassName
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
          {notifications.map((item) => {
            const isUnread = !item.read_at;
            const showNormalAction =
              item.type === "unusual_spending" && Boolean(item.unusual_alert_id);
            return (
              <li key={item.id}>
                <div
                  className={cn(
                    "w-full rounded-xl border p-2.5 transition-colors",
                    isUnread
                      ? "border-primary/25 bg-accent/60"
                      : "border-border bg-background/50"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => void handleMarkNotificationRead(item)}
                    className="w-full cursor-pointer rounded-lg text-left hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                  {showNormalAction && (
                    <div className="mt-2 flex items-center justify-end border-t border-border/60 pt-2">
                      <button
                        type="button"
                        disabled={markingNormalId === item.id}
                        onClick={() => void handleMarkUnusualNormal(item)}
                        className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border bg-card px-2.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                      >
                        {t("alerts.thisIsNormalButton")}
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {isAuthenticated && (
        <div className="mt-2 border-t border-border pt-2">
          <Link
            href="/settings#notifications"
            onClick={() => setNotifOpen(false)}
            className="flex min-h-9 items-center justify-between rounded-xl px-2 text-xs font-semibold text-primary hover:bg-muted"
          >
            <span>{t("topbar.notificationSettingsLink")}</span>
          </Link>
        </div>
      )}
    </div>
  );

  const sidebarItems: SidebarNavItem[] = isAuthenticated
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
          id: "help",
          href: "/coming-soon?feature=support",
          label: t("nav.helpSupport"),
          icon: HelpCircle,
          match: (p, f) => p.startsWith("/coming-soon") && f === "support",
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
          id: "privacy",
          href: "/privacy",
          label: t("nav.privacy"),
          icon: ShieldCheck,
          match: (p) => p.startsWith("/privacy"),
        },
        {
          id: "login",
          href: "/login",
          label: t("auth.signInButton"),
          icon: LogIn,
          match: (p) => p.startsWith("/login") || p.startsWith("/signup"),
        },
      ];

  const mobileQuickLinks = isAuthenticated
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
    : sidebarItems.map((i) => ({
        href: i.href,
        label: i.label,
        icon: i.icon,
        match: (p: string) => i.match(p, activeFeature),
      }));

  const cycleTheme = () => {
    const order: ThemePreference[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(theme) + 1) % order.length];
    setTheme(next);
  };

  const togglePalette = () => {
    const next: ThemePalette = palette === "green" ? "gold" : "green";
    void savePaletteOfflineFirst({ userId, palette: next, isOnline });
  };

  const cycleTextSize = () => {
    const order: TextSizePreference[] = ["normal", "large", "xl"];
    const next = order[(order.indexOf(textSize) + 1) % order.length];
    setTextSize(next);
  };

  const bcp47 = LOCALE_LABELS[locale].bcp47;
  const formattedDate = isClient
    ? formatDateInTimezone(nowTick, effectiveTimezone, bcp47, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "";
  const formattedWeekday = isClient
    ? formatDateInTimezone(nowTick, effectiveTimezone, bcp47, {
        weekday: "short",
      })
    : "";
  const formattedTime = isClient
    ? formatDateInTimezone(nowTick, effectiveTimezone, bcp47, {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

  const ThemeIcon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;

  const renderSidebarNavContent = (options?: {
    onNavigate?: () => void;
    onClose?: () => void;
  }) => {
    const onNavigate = options?.onNavigate;
    const onClose = options?.onClose;
    return (
      <div className="flex h-full min-h-0 flex-col">
        {/* Pinned Sidebar Header + Close Action Button */}
        <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-5 pb-3">
          <Link
            href="/"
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

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("nav.closeSidebar")}
              title={t("nav.closeSidebar")}
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <PanelLeftClose className="hidden size-4 lg:block" aria-hidden="true" />
              <X className="size-4 lg:hidden" aria-hidden="true" />
            </button>
          )}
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
          <div className="flex justify-center px-3 pb-2">
            <PlantCoinsIllustration className="h-32 w-44" />
          </div>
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
      <div className="mx-auto flex min-h-dvh w-full flex-col bg-background lg:h-[calc(100dvh-1.5rem)] xl:h-[calc(100dvh-2rem)] lg:max-w-[1440px] lg:flex-row lg:overflow-hidden lg:rounded-[24px] lg:border lg:border-border lg:shadow-sm">
        {/* Desktop Persistent/Collapsible Left Sidebar (1024px+) */}
        <aside
          className={cn(
            desktopSidebarOpen
              ? "hidden lg:flex lg:h-full lg:w-64 lg:shrink-0 lg:flex-col lg:overflow-hidden lg:border-r lg:border-border lg:bg-card xl:w-[272px]"
              : "hidden"
          )}
        >
          {renderSidebarNavContent({
            onClose: () => setDesktopSidebarOpen(false),
          })}
        </aside>

        {/* Main Shell Area */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Desktop / Tablet Top Bar */}
          <header className="hidden h-[72px] shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-5 md:flex lg:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {/* Tablet Sidebar Collapsible Button (768px - 1023px) */}
              <button
                type="button"
                onClick={() => setTabletDrawerOpen(true)}
                aria-label={t("common.openMenu")}
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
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
                    placeholder={t("topbar.searchPlaceholder")}
                    aria-label={t("topbar.searchLabel")}
                    className="h-11 w-full rounded-full border border-border bg-background pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <BrandLogoMark className="size-8" />
                  <span className="text-sm font-bold">{APP_CONFIG.name}</span>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-3 lg:gap-4">
              {/* Date + Weekday + Live Time */}
              {isClient && (
                <div className="hidden items-center gap-4 text-xs lg:flex">
                  <div className="flex items-center gap-2 text-foreground">
                    <Calendar
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <div className="leading-tight">
                      <p className="font-medium tabular-nums">{formattedDate}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {formattedWeekday}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-foreground tabular-nums">
                    <Clock
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span>{formattedTime}</span>
                  </div>
                </div>
              )}

              {/* Notification Bell Dropdown */}
              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  aria-expanded={notifOpen}
                  aria-label={
                    notificationCount > 0
                      ? t("topbar.notificationsCount", { count: notificationCount })
                      : t("topbar.notificationsLabel")
                  }
                  onClick={handleToggleNotifications}
                  className="hit-extend relative flex size-11 cursor-pointer items-center justify-center rounded-full border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Bell className="size-4" aria-hidden="true" />
                  {notificationCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                      {notificationCount}
                    </span>
                  )}
                </button>

                {notifOpen && renderNotificationDropdown("right-0")}
              </div>

              {/* User Avatar & Dropdown */}
              <div ref={userMenuRef} className="relative">
                <button
                  type="button"
                  aria-expanded={userMenuOpen}
                  aria-label={t("topbar.userMenuLabel")}
                  onClick={() => {
                    setUserMenuOpen((v) => !v);
                    setNotifOpen(false);
                  }}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-background py-1 pl-1.5 pr-3 text-left text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                    {isAuthenticated ? initials : "MM"}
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
                    className="card-soft-surface absolute right-0 top-13 z-50 w-64 space-y-2 rounded-2xl bg-card p-3 shadow-lg"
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
                          className="flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-background px-2 text-xs hover:bg-muted"
                        >
                          <ThemeIcon className="size-3.5" aria-hidden="true" />
                          <span className="truncate capitalize">{theme}</span>
                        </button>
                        <button
                          type="button"
                          onClick={togglePalette}
                          aria-label={`${t("common.palette")}: ${palette}`}
                          className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background px-2 text-xs font-medium hover:bg-muted"
                        >
                          {t(`common.palettes.${palette}`)}
                        </button>
                        <button
                          type="button"
                          onClick={cycleTextSize}
                          aria-label={t("common.textSizeLabel", {
                            size: t(`common.textSizes.${textSize}`),
                          })}
                          className="flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-background px-2 text-xs hover:bg-muted"
                        >
                          <Type className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1 border-t border-border pt-2">
                      {isAuthenticated && (
                        <Link
                          href="/settings"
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
                        onClick={() => setUserMenuOpen(false)}
                        className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        <ShieldCheck
                          className="size-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <span>{t("nav.privacy")}</span>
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
          </header>

          {/* Compact Mobile Top Header (360px: logo, bell, avatar) */}
          <header
            ref={mobileActionsRef}
            className="pt-safe sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-border bg-card/95 px-3 py-2 backdrop-blur-md md:hidden"
          >
            <Link
              href="/"
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-xl px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BrandLogoMark className="size-8 shrink-0" />
              <span className="truncate text-sm font-bold tracking-tight text-foreground">
                {APP_CONFIG.name}
              </span>
            </Link>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                aria-expanded={notifOpen}
                aria-label={
                  notificationCount > 0
                    ? t("topbar.notificationsCount", { count: notificationCount })
                    : t("topbar.notificationsLabel")
                }
                onClick={handleToggleNotifications}
                className="hit-extend relative flex size-11 cursor-pointer items-center justify-center rounded-full border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Bell className="size-4" aria-hidden="true" />
                {notificationCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                    {notificationCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                aria-expanded={userMenuOpen}
                aria-label={t("topbar.userMenuLabel")}
                onClick={() => {
                  setUserMenuOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex size-11 cursor-pointer items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {isAuthenticated ? initials : "MM"}
              </button>
            </div>

            {notifOpen && renderNotificationDropdown("right-3 top-14")}

            {userMenuOpen && (
              <div
                role="menu"
                aria-label={t("topbar.userMenuLabel")}
                className="card-soft-surface absolute right-3 top-14 z-50 w-64 space-y-2 rounded-2xl bg-card p-3 shadow-lg"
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
                      className="flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-background px-2 text-xs font-medium"
                    >
                      <ThemeIcon className="size-3.5" aria-hidden="true" />
                      <span className="capitalize">{theme}</span>
                    </button>
                    <button
                      type="button"
                      onClick={togglePalette}
                      aria-label={`${t("common.palette")}: ${palette}`}
                      className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background px-2 text-xs font-medium"
                    >
                      {t(`common.palettes.${palette}`)}
                    </button>
                  </div>
                </div>
                <div className="space-y-1 border-t border-border pt-2">
                  {isAuthenticated && (
                    <Link
                      href="/settings"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium hover:bg-muted"
                    >
                      <Settings className="size-4" aria-hidden="true" />
                      <span>{t("nav.settings")}</span>
                    </Link>
                  )}
                  <Link
                    href="/privacy"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium hover:bg-muted"
                  >
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    <span>{t("nav.privacy")}</span>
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
          </header>

          {/* Main Workspace Content (scrolls independently on laptop view without visible scrollbar) */}
          <main className="no-scrollbar min-w-0 flex-1 pb-24 md:pb-8 lg:overflow-y-auto lg:overscroll-contain">
            {!isOnline && (
              <div
                role="status"
                className="border-b border-warning/30 bg-warning-muted px-4 py-2 text-center text-xs font-medium text-warning"
              >
                {t("common.offlineBanner")}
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
        </div>

        {/* Tablet Collapsible Sidebar Drawer */}
        {tabletDrawerOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("nav.mainLabel")}
            className="fixed inset-0 z-50 flex bg-black/50 lg:hidden"
            onClick={(e) => {
              if (e.target === e.currentTarget) setTabletDrawerOpen(false);
            }}
          >
            <div className="h-full w-68 overflow-hidden border-r border-border bg-card shadow-2xl">
              {renderSidebarNavContent({
                onNavigate: () => setTabletDrawerOpen(false),
                onClose: () => setTabletDrawerOpen(false),
              })}
            </div>
          </div>
        )}

        {/* Mobile "More" Full Menu Bottom Sheet */}
        {moreSheetOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("nav.allNavigation")}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMoreSheetOpen(false);
            }}
          >
            <div className="card-soft-surface max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-card p-5 pb-7 shadow-2xl sm:rounded-3xl">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">
                  {t("nav.allNavigation")}
                </h2>
                <button
                  type="button"
                  aria-label={t("common.closeMenu")}
                  onClick={() => setMoreSheetOpen(false)}
                  className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background hover:bg-muted"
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
                      onClick={() => setMoreSheetOpen(false)}
                      className={cn(
                        "flex min-h-11 items-center gap-2.5 rounded-2xl border px-3 py-2 text-xs font-medium",
                        active
                          ? "border-primary/40 bg-accent text-accent-foreground"
                          : "border-border bg-background text-foreground hover:bg-muted"
                      )}
                    >
                      <Icon
                        className="size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
                {isAuthenticated && (
                  <>
                    <Link
                      href="/recurring"
                      onClick={() => setMoreSheetOpen(false)}
                      className="flex min-h-11 items-center gap-2.5 rounded-2xl border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      <Repeat
                        className="size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span className="truncate">{t("nav.recurring")}</span>
                    </Link>
                    <Link
                      href="/install"
                      onClick={() => setMoreSheetOpen(false)}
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
                  onChange={(e) => setLocale(e.target.value as AppLocale)}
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
                  onClick={cycleTheme}
                  className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-medium"
                >
                  <ThemeIcon className="size-4" aria-hidden="true" />
                  <span className="capitalize">{theme}</span>
                </button>
                <button
                  type="button"
                  onClick={togglePalette}
                  className="flex min-h-11 cursor-pointer items-center rounded-xl border border-border bg-background px-3 text-xs font-medium"
                >
                  {t(`common.palettes.${palette}`)}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Bottom Navigation Bar (Today, Add, History, More) */}
        <nav
          aria-label={t("nav.mobileLabel")}
          className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 px-2 pt-2 backdrop-blur-md md:hidden"
        >
          <div className="mx-auto flex max-w-lg items-center justify-around gap-1">
            {mobileQuickLinks.map((item) => {
              const active = item.match(pathname);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onTouchStart={() => handleIntentPrefetch(item.href)}
                  onFocus={() => handleIntentPrefetch(item.href)}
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
                type="button"
                aria-expanded={moreSheetOpen}
                onClick={() => setMoreSheetOpen(true)}
                className="flex min-h-12 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl border border-transparent px-1.5 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LayoutGrid className="size-4 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate">{t("nav.more")}</span>
              </button>
            )}
          </div>
        </nav>
      </div>
    </div>
  );
}

function AppShellFallback({ wideLayout }: { wideLayout?: boolean }) {
  return (
    <div className="min-h-dvh w-full bg-frame text-foreground lg:p-3 xl:p-4">
      <div className="mx-auto min-h-dvh w-full bg-background lg:min-h-[calc(100dvh-2rem)] lg:max-w-[1440px] lg:rounded-[24px] lg:border lg:border-border">
        <main
          className={cn(
            "mx-auto w-full px-3 py-4 sm:px-6 sm:py-6",
            wideLayout ? "max-w-[1360px]" : "max-w-4xl"
          )}
        >
          <div className="space-y-4">
            <div className="h-24 animate-pulse rounded-3xl bg-muted/40" />
            <div className="h-48 animate-pulse rounded-3xl bg-muted/30" />
          </div>
        </main>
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
        <React.Suspense fallback={<AppShellFallback wideLayout={props.wideLayout} />}>
          <AppShellInner {...props} />
        </React.Suspense>
      </AppLockGate>
    </SyncProvider>
  );
}
