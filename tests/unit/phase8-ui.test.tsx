// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import enMessages from "@/messages/en.json";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { ReportsClient } from "@/components/reports/reports-client";
import { CalendarClient } from "@/components/calendar/calendar-client";
import { SettingsClient } from "@/components/settings/settings-client";
import type { LocalCategory, LocalSettings, LocalTransaction } from "@/lib/offline/db";

vi.mock("next/navigation", () => ({
  usePathname: () => "/reports",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const RAW_KEY_RE = new RegExp(
  `\\b(${Object.keys(enMessages).join("|")})\\.[a-z0-9][a-zA-Z0-9_.]+\\b`
);

const USER_ID = "11111111-1111-4111-8111-111111111111";
const TODAY = "2026-12-09";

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
  report_default_tab: "month",
  report_default_range: "this_month",
  monthly_report_email_enabled: true,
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
    id: "tx-inc-1",
    user_id: USER_ID,
    household_id: null,
    category_id: null,
    type: "income",
    amount: "20000.00",
    currency: "INR",
    item: "Salary",
    note: null,
    tx_date: "2026-12-01",
    tx_at: "2026-12-01T09:00:00Z",
    need_want: null,
    is_private: false,
    source: "manual",
    client_tx_id: "tx-inc-1",
    recurring_rule_id: null,
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-01T09:00:00Z",
    deleted_at: null,
  },
  {
    id: "tx-exp-1",
    user_id: USER_ID,
    household_id: null,
    category_id: "cat-food",
    type: "expense",
    amount: "1500.00",
    currency: "INR",
    item: "Groceries",
    note: null,
    tx_date: "2026-12-08",
    tx_at: "2026-12-08T12:00:00Z",
    need_want: "need",
    is_private: false,
    source: "manual",
    client_tx_id: "tx-exp-1",
    recurring_rule_id: null,
    created_at: "2026-12-08T12:00:00Z",
    updated_at: "2026-12-08T12:00:00Z",
    deleted_at: null,
  },
];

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
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/bootstrap")) {
        return new Response(
          JSON.stringify({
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
            unusualAlerts: [],
            householdMembers: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/notifications")) {
        return new Response(JSON.stringify({ notifications: [], unreadCount: 0 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/reports/views")) {
        return new Response(
          JSON.stringify({
            view: {
              id: "view-1",
              name: "My Food View",
              tab: "month",
              filters: { dateFrom: "2026-12-01", dateTo: "2026-12-31" },
              created_at: "2026-12-09T00:00:00Z",
              updated_at: "2026-12-09T00:00:00Z",
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/reports/share")) {
        return new Response(
          JSON.stringify({
            share: {
              id: "share-1",
              title: "Report Share",
              expires_at: "2026-12-10T10:00:00Z",
              revoked_at: null,
              created_at: "2026-12-09T10:00:00Z",
            },
            sharePath: "/shared/report/abc.sig",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/reports/test-email")) {
        return new Response(
          JSON.stringify({ ok: true, reportMonth: "2026-11", messageId: "msg-1" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/household")) {
        return new Response(
          JSON.stringify({
            household: null,
            members: [],
            sentInvitations: [],
            receivedInvitations: [],
            activityLog: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/security/status")) {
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
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (
        url.includes("/api/backup/cloud") ||
        url.includes("/api/push/subscriptions")
      ) {
        return new Response(JSON.stringify({ backups: [], subscriptions: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Phase 8 — Reports Studio, Calendar & Settings UI", () => {
  it("renders ReportsClient across Day, Week and Month tabs without raw keys in en, ta and hi", async () => {
    for (const locale of ["en", "ta", "hi"] as const) {
      const { container, unmount } = renderWithProviders(
        <ReportsClient
          userId={USER_ID}
          userEmail="user@example.test"
          hasHousehold={false}
          initialSettings={SETTINGS}
          initialTransactions={TRANSACTIONS}
          initialCategories={CATEGORIES}
          initialTodayDate={TODAY}
        />,
        locale
      );

      expect(screen.getByTestId("reports-as-of")).toBeInTheDocument();
      expect(screen.getByTestId("reports-kpi-income").textContent).toContain("20,000");
      expect(screen.getByTestId("reports-kpi-expense").textContent).toContain("1,500");

      fireEvent.click(screen.getByTestId("reports-tab-week"));
      fireEvent.click(screen.getByTestId("reports-tab-day"));
      fireEvent.click(screen.getByTestId("reports-tab-month"));

      expect(container.textContent).not.toMatch(RAW_KEY_RE);
      expect(container.textContent).not.toMatch(/\b(Infinity|NaN)\b/);
      unmount();
    }
  });

  it("saves filter views and generates 24h share links from ReportsClient", async () => {
    renderWithProviders(
      <ReportsClient
        userId={USER_ID}
        userEmail="user@example.test"
        hasHousehold={false}
        initialSettings={SETTINGS}
        initialTransactions={TRANSACTIONS}
        initialCategories={CATEGORIES}
        initialTodayDate={TODAY}
      />,
      "en"
    );

    fireEvent.click(screen.getByTestId("reports-filters-toggle"));
    fireEvent.change(screen.getByTestId("reports-save-view-input"), {
      target: { value: "My Food View" },
    });
    fireEvent.click(screen.getByTestId("reports-save-view-btn"));

    await waitFor(() => {
      expect(screen.getByText("My Food View")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("reports-share-toggle"));
    fireEvent.click(screen.getByTestId("reports-create-share-btn"));

    await waitFor(() => {
      expect(screen.getByText(/\/shared\/report\/abc\.sig/)).toBeInTheDocument();
    });
  });

  it("renders CalendarClient heatmap and supports day selection & no-spending toggle", () => {
    const { container } = renderWithProviders(
      <CalendarClient
        userId={USER_ID}
        userEmail="user@example.test"
        hasHousehold={false}
        initialSettings={SETTINGS}
        initialTransactions={TRANSACTIONS}
        initialCategories={CATEGORIES}
        initialTodayDate={TODAY}
      />,
      "en"
    );

    expect(screen.getByTestId("calendar-heatmap-grid")).toBeInTheDocument();
    expect(screen.getByTestId("calendar-day-2026-12-08")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("calendar-day-2026-12-07"));
    expect(screen.getByTestId("calendar-no-spend-toggle")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(RAW_KEY_RE);
  });

  it("renders monthly report email settings and triggers 'Send me a test report now'", async () => {
    renderWithProviders(
      <SettingsClient
        userId={USER_ID}
        userEmail="user@example.test"
        initialSettings={SETTINGS}
      />,
      "en"
    );

    fireEvent.click(screen.getByTestId("settings-hub-notifications"));
    expect(screen.getByTestId("monthly-report-email-toggle")).toBeChecked();
    fireEvent.click(screen.getByTestId("send-test-report-btn"));

    await waitFor(() => {
      expect(
        screen.getByText(/Test monthly PDF report sent to your email/i)
      ).toBeInTheDocument();
    });
  });
});
