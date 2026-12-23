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
import { AppShell } from "@/components/layout/app-shell";
import { DecisionPanelCard } from "@/components/dashboard/decision-panel-card";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { SettingsClient } from "@/components/settings/settings-client";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import type { Phase4WorkspaceBundle, UnusualAlertRecord } from "@/lib/decisions/types";
import type { LocalCategory, LocalSettings, LocalTransaction } from "@/lib/offline/db";

const routerPushMock = vi.fn();
const routerRefreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    push: routerPushMock,
    replace: vi.fn(),
    refresh: routerRefreshMock,
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const RAW_KEY_RE = new RegExp(
  `\\b(${Object.keys(enMessages).join("|")})\\.[a-z0-9][a-zA-Z0-9_.]+\\b`
);

const USER_ID = "11111111-1111-4111-8111-111111111111";
const TODAY = getLocalDateKeyInTimezone(new Date(), "Asia/Kolkata");
const ALERT_ID = "77777777-7777-4777-8777-777777777771";
const NOTIF_ID = "88888888-8888-4888-8888-888888888881";

const SETTINGS: LocalSettings = {
  user_id: USER_ID,
  language: "en",
  currency: "INR",
  number_format: "indian",
  timezone: "Asia/Kolkata",
  reminder_time: "18:00",
  reminder_enabled: false,
  weekly_summary_enabled: false,
  budget_alerts_enabled: true,
  due_reminders_enabled: true,
  due_reminder_days_before: [3, 1],
  unusual_alerts_enabled: true,
  unusual_alert_sensitivity: "medium",
  unusual_alerts_push_enabled: true,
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

const CATEGORIES: LocalCategory[] = [
  {
    id: "cat-food",
    user_id: USER_ID,
    household_id: null,
    system_key: "food",
    name: "Food",
    is_custom_name: false,
    icon: "utensils",
    type: "expense",
    is_hidden: false,
    sort_order: 1,
    updated_at: "2026-12-01T00:00:00Z",
  },
];

const TRANSACTIONS: LocalTransaction[] = [
  {
    id: "tx-food-1",
    user_id: USER_ID,
    household_id: null,
    category_id: "cat-food",
    type: "expense",
    amount: "4800.00",
    currency: "INR",
    item: "Family Feast",
    note: null,
    tx_date: TODAY,
    tx_at: `${TODAY}T10:00:00Z`,
    need_want: "want",
    is_private: false,
    source: "manual",
    client_tx_id: "c-food-1",
    recurring_rule_id: null,
    created_at: `${TODAY}T10:00:00Z`,
    updated_at: `${TODAY}T10:00:00Z`,
    deleted_at: null,
  },
];

const ACTIVE_ALERT: UnusualAlertRecord = {
  id: ALERT_ID,
  user_id: USER_ID,
  alert_key: "unusual:cat:cat-food:2026-12",
  rule_type: "category_spike",
  pattern_key: "category_spike:cat-food",
  category_id: "cat-food",
  transaction_id: null,
  notification_id: NOTIF_ID,
  local_date: TODAY,
  month_key: TODAY.slice(0, 7),
  amount: "4800.00",
  baseline_amount: "3000.00",
  percent_above: 60,
  reason_key: "alerts.reasons.categorySpike",
  reason_params: {
    category: "Food",
    pct: 60,
    current: "₹4,800",
    average: "₹3,000",
  },
  title: "Food spending surge",
  body: "Food is 60% higher than your 3-month average (₹4,800 vs ₹3,000).",
  link: `/history?startDate=${TODAY.slice(0, 7)}-01&endDate=${TODAY.slice(0, 7)}-31&categoryId=cat-food&type=expense`,
  status: "active",
  resolved_at: null,
  created_at: `${TODAY}T10:01:00Z`,
};

function renderWithProviders(
  ui: React.ReactElement,
  locale: "en" | "ta" | "hi" = "en"
) {
  window.localStorage.setItem("mm_locale", locale);
  return render(
    <ThemeProvider initialTheme="light" initialPalette="green">
      <I18nProvider initialLocale={locale}>{ui}</I18nProvider>
    </ThemeProvider>
  );
}

beforeEach(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: true,
  });

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url === "/api/notifications") {
        return new Response(
          JSON.stringify({
            unreadCount: 1,
            notifications: [
              {
                id: NOTIF_ID,
                type: "unusual_spending",
                title: ACTIVE_ALERT.title,
                body: ACTIVE_ALERT.body,
                link: ACTIVE_ALERT.link,
                read_at: null,
                created_at: ACTIVE_ALERT.created_at,
                unusual_alert_id: ALERT_ID,
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url === "/api/alerts/unusual/feedback") {
        return new Response(
          JSON.stringify({ ok: true, action: "normal", alertId: ALERT_ID }),
          { status: 200 }
        );
      }

      if (url === "/api/alerts/unusual") {
        return new Response(JSON.stringify({ alerts: [ACTIVE_ALERT] }), {
          status: 200,
        });
      }

      if (url === "/api/bootstrap") {
        return new Response(
          JSON.stringify({
            userId: USER_ID,
            email: "user@example.com",
            settings: SETTINGS,
            categories: CATEGORIES,
            shortcuts: [],
            transactions: TRANSACTIONS,
            dailyLogs: [],
            recurringRules: [],
            summaries: null,
            budgets: [],
            goals: [],
            plannedExpenses: [],
            loans: [],
            billsDues: [],
            unusualAlerts: [ACTIVE_ALERT],
            household: null,
            householdMembers: [],
          }),
          { status: 200 }
        );
      }

      if (url === "/api/settings" && init?.method === "PATCH") {
        const patch = JSON.parse(String(init.body || "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ settings: { ...SETTINGS, ...patch } }), {
          status: 200,
        });
      }

      if (url === "/api/household") {
        return new Response(
          JSON.stringify({
            household: null,
            members: [],
            sentInvitations: [],
            receivedInvitations: [],
            activityLog: [],
          }),
          { status: 200 }
        );
      }

      if (url === "/api/security/status") {
        return new Response(
          JSON.stringify({
            appLockEnabled: false,
            pinSet: false,
            biometricEnabled: false,
            timeoutSeconds: 300,
            locked: false,
            canResetViaReauth: false,
            weeklyBackupEnabled: false,
            lastWeeklyBackupAt: null,
            credentials: [],
          }),
          { status: 200 }
        );
      }

      if (url === "/api/backup/cloud" || url === "/api/push/subscriptions") {
        return new Response(JSON.stringify({ backups: [], subscriptions: [] }), {
          status: 200,
        });
      }

      return new Response(JSON.stringify({}), { status: 200 });
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Phase 7 UI — Notification Bell 'This is normal' & Unread State", () => {
  it("shows unusual spending reason and 'This is normal' inside Top-Bar bell and submits feedback cleanly", async () => {
    renderWithProviders(
      <AppShell userId={USER_ID} userEmail="user@example.com" timezone="Asia/Kolkata">
        <div>Workspace Content</div>
      </AppShell>
    );

    const bellBtns = await screen.findAllByRole("button", {
      name: /Notifications \(1\)/i,
    });
    expect(bellBtns.length).toBeGreaterThanOrEqual(1);

    fireEvent.click(bellBtns[0]!);
    const dropdowns = await screen.findAllByTestId("notifications-dropdown");
    const dropdown = dropdowns[0]!;
    expect(
      within(dropdown).getByText(/Food is 60% higher than your 3-month average/i)
    ).toBeInTheDocument();

    const normalBtn = within(dropdown).getByRole("button", {
      name: "This is normal",
    });
    fireEvent.click(normalBtn);

    await waitFor(() => {
      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
        "/api/alerts/unusual/feedback",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            alertId: ALERT_ID,
            notificationId: NOTIF_ID,
            action: "normal",
          }),
        })
      );
    });

    await waitFor(() => {
      expect(
        within(dropdown).queryByRole("button", { name: "This is normal" })
      ).toBeNull();
    });
  });
});

describe("Phase 7 UI — Decision Panel Active Alerts & Dashboard Totals", () => {
  it("shows active unusual alerts in Decision Panel linking to related entries and supports 'This is normal'", async () => {
    const initialDecisions: Phase4WorkspaceBundle = {
      budgets: [],
      goals: [],
      plannedExpenses: [],
      loans: [],
      billsDues: [],
      unusualAlerts: [ACTIVE_ALERT],
    };

    const { container } = renderWithProviders(
      <DashboardClient
        userId={USER_ID}
        userEmail="user@example.com"
        displayName="Arun"
        hasHousehold={false}
        initialSettings={SETTINGS}
        initialTransactions={TRANSACTIONS}
        initialCategories={CATEGORIES}
        initialDecisions={initialDecisions}
      />
    );

    const alertsCard = await screen.findByTestId("unusual-alerts-card");
    expect(alertsCard).toHaveTextContent(
      /Food is 60% higher than your 3-month average/i
    );

    const link = within(alertsCard).getByRole("link", {
      name: /View related entries/i,
    });
    expect(link).toHaveAttribute(
      "href",
      expect.stringContaining("categoryId=cat-food")
    );

    // Dashboard balance / spend total remains intact (-₹4,800 net from one 4,800 expense)
    expect(container.textContent).toContain("₹4,800");
    expect(container.textContent).not.toMatch(RAW_KEY_RE);

    fireEvent.click(within(alertsCard).getByRole("button", { name: "This is normal" }));
    await waitFor(() => {
      expect(screen.queryByTestId("unusual-alerts-card")).toBeNull();
    });
  });

  it("translates Decision Panel unusual alert card cleanly across English, Tamil, and Hindi", () => {
    for (const loc of ["en", "ta", "hi"] as const) {
      const view = renderWithProviders(
        <DecisionPanelCard
          loading={false}
          error={false}
          insights={[]}
          unusualAlerts={[ACTIVE_ALERT]}
          onMarkAlertNormal={vi.fn()}
          onRetry={vi.fn()}
        />,
        loc
      );
      expect(view.container.textContent).not.toMatch(RAW_KEY_RE);
      expect(view.container.textContent).toContain("60%");
      view.unmount();
    }
  });
});

describe("Phase 7 UI — Unusual Spending Settings Controls", () => {
  it("renders alerts toggle, low/medium/high sensitivity, and push toggle and persists changes", async () => {
    const { container } = renderWithProviders(
      <SettingsClient
        userId={USER_ID}
        userEmail="user@example.com"
        initialSettings={SETTINGS}
      />
    );

    fireEvent.click(screen.getByTestId("settings-hub-notifications"));
    const enabledToggle = await screen.findByTestId("unusual-alerts-toggle");
    const highBtn = screen.getByTestId("unusual-sensitivity-high");
    const pushToggle = screen.getByTestId("unusual-alerts-push-toggle");

    expect(enabledToggle).toBeChecked();
    expect(pushToggle).toBeChecked();

    fireEvent.click(highBtn);
    fireEvent.click(pushToggle);

    const saveButtons = screen.getAllByRole("button", { name: "Save" });
    fireEvent.click(saveButtons[0]!);

    await waitFor(() => {
      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
        "/api/settings",
        expect.objectContaining({
          method: "PATCH",
        })
      );
    });

    const settingsCalls = vi
      .mocked(globalThis.fetch)
      .mock.calls.filter(
        ([u, opt]) => u === "/api/settings" && opt?.method === "PATCH"
      );
    const lastBody = JSON.parse(
      String(settingsCalls[settingsCalls.length - 1]![1]!.body)
    );
    expect(lastBody.unusual_alerts_enabled).toBe(true);
    expect(lastBody.unusual_alert_sensitivity).toBe("high");
    expect(lastBody.unusual_alerts_push_enabled).toBe(false);
    expect(container.textContent).not.toMatch(RAW_KEY_RE);
  });
});
