// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import enMessages from "@/messages/en.json";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { AccountStatusProvider } from "@/components/account/account-status-context";
import { AppLockProvider } from "@/components/security/app-lock-context";
import { AccountClient } from "@/components/account/account-client";
import { AdminClient } from "@/components/admin/admin-client";
import { SettingsClient } from "@/components/settings/settings-client";
import type { LocalSettings } from "@/lib/offline/db";

const routerPushMock = vi.fn();
const routerReplaceMock = vi.fn();
const routerRefreshMock = vi.fn();
let currentMockPathname = "/account";

vi.mock("next/navigation", () => ({
  usePathname: () => currentMockPathname,
  useRouter: () => ({
    push: routerPushMock,
    replace: routerReplaceMock,
    refresh: routerRefreshMock,
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

const RAW_KEY_RE = new RegExp(
  `\\b(${Object.keys(enMessages).join("|")})\\.[a-z0-9][a-zA-Z0-9_.]+\\b`
);

const USER_ID = "11111111-1111-4111-8111-111111111111";

const SETTINGS: LocalSettings = {
  user_id: USER_ID,
  language: "en",
  currency: "INR",
  number_format: "indian",
  timezone: "Asia/Kolkata",
  reminder_time: "18:00",
  reminder_enabled: false,
  weekly_summary_enabled: false,
  week_start_day: "monday",
  theme: "light",
  palette: "green",
  text_size: "normal",
  monthly_income: null,
  monthly_savings_goal: null,
  onboarding_completed: true,
  active_household_id: null,
  updated_at: "2026-12-01T00:00:00Z",
};

function renderWithAppContext(
  ui: React.ReactElement,
  options?: {
    locale?: "en" | "ta" | "hi";
    isOwner?: boolean;
    deletionScheduledFor?: string | null;
    appLocked?: boolean;
  }
) {
  return render(
    <ThemeProvider initialTheme="light" initialPalette="green">
      <I18nProvider initialLocale={options?.locale ?? "en"}>
        <AccountStatusProvider
          value={{
            displayName: "Arun",
            avatarUrl: null,
            plan: "free",
            deletionScheduledFor: options?.deletionScheduledFor ?? null,
            isOwner: options?.isOwner ?? false,
          }}
        >
          <AppLockProvider
            value={{
              appLockEnabled: Boolean(options?.appLocked),
              biometricEnabled: false,
              timeoutSeconds: 300,
              initialLocked: Boolean(options?.appLocked),
              canResetViaReauth: false,
            }}
          >
            {ui}
          </AppLockProvider>
        </AccountStatusProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}

let mockPendingNewEmail: string | null = null;

describe("Phase 10 UI — /account, /admin, Navigation, Free/Premium Gate & Direct-URL App Lock", () => {
  beforeEach(() => {
    currentMockPathname = "/account";
    mockPendingNewEmail = null;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches:
          query.includes("min-width: 1024px") || query.includes("min-width: 768px"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/push/subscriptions")) {
        return new Response(
          JSON.stringify({
            devices: [
              {
                id: "dev-1",
                endpoint_hash: "current-hash",
                user_agent: "Mozilla/5.0 Chrome/125.0 Windows",
                created_at: "2026-12-01T00:00:00Z",
                last_seen_at: "2026-12-10T10:00:00Z",
              },
            ],
            pushConfigured: false,
            vapidPublicKey: null,
          }),
          { status: 200 }
        );
      }
      if (url.includes("/api/account/profile")) {
        return new Response(
          JSON.stringify({
            profile: {
              user_id: USER_ID,
              email: "arun@example.test",
              pending_new_email: mockPendingNewEmail,
              display_name: "Arun",
              plan: "free",
              deletion_requested_at: null,
              deletion_scheduled_for: null,
            },
            reauth: { ok: true, via: "session", method: "password" },
            currentSession: { last_sign_in_at: "2026-12-14T06:00:00Z" },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/api/notifications")) {
        return new Response(JSON.stringify({ notifications: [], unreadCount: 0 }), {
          status: 200,
        });
      }
      if (url.includes("/api/bootstrap")) {
        return new Response(
          JSON.stringify({
            categories: [],
            transactions: [],
            shortcuts: [],
            budgets: [],
            goals: [],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "true");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders /account cleanly across en, ta, and hi without raw keys and displays honest session notice + Settings links", async () => {
    mockPendingNewEmail = "arun.new@example.test";
    for (const loc of ["en", "ta", "hi"] as const) {
      const { container, unmount } = renderWithAppContext(
        <AccountClient
          userId={USER_ID}
          userEmail="arun@example.test"
          pendingNewEmail="arun.new@example.test"
          displayName="Arun"
          avatarUrl={null}
          plan="free"
          deletionRequestedAt={null}
          deletionScheduledFor={null}
          reauthSatisfied
          reauthMethod="password"
          initialSettings={SETTINGS}
        />,
        { locale: loc, isOwner: false }
      );

      await waitFor(() => {
        expect(screen.getByTestId("account-page-root")).toBeInTheDocument();
      });
      expect(screen.getByTestId("account-profile-email")).toHaveTextContent(
        "arun@example.test"
      );
      expect(screen.getByTestId("toggle-reauth-pw-btn")).toBeInTheDocument();
      expect(screen.getByTestId("toggle-confirm-pw-btn")).toBeInTheDocument();
      if (loc === "en") {
        const reauthInput = document.getElementById(
          "reauth-password"
        ) as HTMLInputElement;
        expect(reauthInput.type).toBe("password");
        fireEvent.click(screen.getByTestId("toggle-reauth-pw-btn"));
        expect(reauthInput.type).toBe("text");
      }
      expect(screen.getByTestId("pending-email-banner")).toBeInTheDocument();
      expect(screen.getByTestId("honest-sessions-note")).toBeInTheDocument();
      expect(screen.getByTestId("account-plan-card")).toBeInTheDocument();
      expect(document.querySelector("aside a[href='/account']")).toBeInTheDocument();
      expect(document.querySelector("aside a[href='/admin']")).toBeNull();
      expect(container.textContent).not.toMatch(RAW_KEY_RE);
      unmount();
    }
  });

  it("shows 7-day deletion grace banner globally with cancel action and Settings premium lock for free users", async () => {
    currentMockPathname = "/settings";
    renderWithAppContext(
      <SettingsClient
        userId={USER_ID}
        userEmail="arun@example.test"
        initialSettings={SETTINGS}
        userPlan="free"
      />,
      { locale: "en", deletionScheduledFor: "2026-12-21T00:00:00Z" }
    );

    expect(screen.getByTestId("deletion-grace-banner")).toBeInTheDocument();

    const linksCard = screen.getByTestId("settings-more-pages-card");
    expect(within(linksCard).getByRole("link", { name: "Account" })).toHaveAttribute(
      "href",
      "/account"
    );
    expect(within(linksCard).getByRole("link", { name: "Security" })).toHaveAttribute(
      "href",
      "/security"
    );
    expect(within(linksCard).getByRole("link", { name: "Household" })).toHaveAttribute(
      "href",
      "/household"
    );

    fireEvent.click(screen.getByTestId("settings-hub-notifications"));
    expect(screen.getByTestId("monthly-report-email-toggle")).toBeDisabled();
    expect(screen.getByTestId("monthly-report-premium-badge")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-subpage-back"));

    fireEvent.click(screen.getByTestId("banner-cancel-deletion-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("deletion-grace-banner")).toBeNull();
    });
  });

  it("shows Owner Admin link and aggregate-only metrics for owner, while blocking /account and /admin under direct-URL App Lock", async () => {
    currentMockPathname = "/admin";

    // Direct URL while App Lock active must block /account & /admin content cleanly
    const lockedAccount = renderWithAppContext(
      <AccountClient
        userId={USER_ID}
        userEmail="owner@example.test"
        pendingNewEmail={null}
        displayName="Owner"
        avatarUrl={null}
        plan="premium"
        deletionRequestedAt={null}
        deletionScheduledFor={null}
        reauthSatisfied
        reauthMethod="password"
        initialSettings={SETTINGS}
      />,
      { locale: "en", isOwner: true, appLocked: true }
    );
    expect(screen.queryByTestId("account-page-root")).toBeNull();
    lockedAccount.unmount();

    const lockedAdmin = renderWithAppContext(
      <AdminClient
        userId={USER_ID}
        userEmail="owner@example.test"
        displayName="Owner"
        initialSettings={SETTINGS}
        initialMetrics={{
          totalUsers: 12,
          newUsers7d: 2,
          newUsers30d: 8,
          dailyActiveUsers: 4,
          notificationsSent: 20,
          notificationsFailed: 0,
          notificationSuccessRate: 100,
          pendingDeletions: 1,
          generatedAt: "2026-12-14T00:00:00Z",
        }}
      />,
      { locale: "en", isOwner: true, appLocked: true }
    );
    expect(screen.queryByTestId("admin-page-root")).toBeNull();
    lockedAdmin.unmount();

    // Unlocked owner sees aggregate counts ONLY
    renderWithAppContext(
      <AdminClient
        userId={USER_ID}
        userEmail="owner@example.test"
        displayName="Owner"
        initialSettings={SETTINGS}
        initialMetrics={{
          totalUsers: 12,
          newUsers7d: 2,
          newUsers30d: 8,
          dailyActiveUsers: 4,
          notificationsSent: 20,
          notificationsFailed: 0,
          notificationSuccessRate: 100,
          pendingDeletions: 1,
          generatedAt: "2026-12-14T00:00:00Z",
        }}
      />,
      { locale: "en", isOwner: true, appLocked: false }
    );

    expect(screen.getByTestId("admin-page-root")).toBeInTheDocument();
    expect(document.querySelector("aside a[href='/admin']")).toBeInTheDocument();
    expect(screen.getByTestId("admin-card-totalUsers")).toHaveTextContent("12");
    expect(screen.getByTestId("admin-card-notificationSuccess")).toHaveTextContent(
      "100%"
    );
  });
});
