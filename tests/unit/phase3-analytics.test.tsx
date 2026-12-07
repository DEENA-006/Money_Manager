// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "@/messages/en.json";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { AnalyticsClient } from "@/components/analytics/analytics-client";
import {
  buildPeriodViewModel,
  computePeriodTotals,
  computeSavingsRate,
  getPeriodBounds,
  getWeekRangeForDate,
  shiftPeriodAnchor,
} from "@/lib/dashboard/aggregations";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import {
  getLocalDb,
  type LocalCategory,
  type LocalSettings,
  type LocalSummaryCache,
  type LocalTransaction,
} from "@/lib/offline/db";

const routerPushMock = vi.fn();
const routerRefreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/analytics",
  useRouter: () => ({
    push: routerPushMock,
    refresh: routerRefreshMock,
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const USER_ID = "user-phase3-test";
const TODAY = getLocalDateKeyInTimezone(new Date(), "Asia/Kolkata");
const THIS_MONTH = TODAY.slice(0, 7);

function makeSettings(overrides: Partial<LocalSettings> = {}): LocalSettings {
  return {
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
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeCategories(): LocalCategory[] {
  return [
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
      updated_at: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "cat-salary",
      user_id: USER_ID,
      household_id: null,
      system_key: "salary_income",
      name: "Salary/Income",
      is_custom_name: false,
      icon: "wallet",
      type: "income",
      is_hidden: false,
      sort_order: 2,
      updated_at: "2026-12-01T00:00:00.000Z",
    },
  ];
}

function makeTransactions(): LocalTransaction[] {
  return [
    {
      id: "tx-inc-1",
      user_id: USER_ID,
      household_id: null,
      category_id: "cat-salary",
      type: "income",
      amount: "10000.00",
      currency: "INR",
      item: "Salary",
      note: null,
      tx_date: TODAY,
      tx_at: `${TODAY}T04:00:00.000Z`,
      need_want: null,
      is_private: false,
      source: "manual",
      client_tx_id: "tx-inc-1",
      recurring_rule_id: null,
      created_at: `${TODAY}T04:00:00.000Z`,
      updated_at: `${TODAY}T04:00:00.000Z`,
      deleted_at: null,
    },
    {
      id: "tx-need-1",
      user_id: USER_ID,
      household_id: null,
      category_id: "cat-food",
      type: "expense",
      amount: "1500.00",
      currency: "INR",
      item: "Groceries",
      note: null,
      tx_date: TODAY,
      tx_at: `${TODAY}T06:00:00.000Z`,
      need_want: "need",
      is_private: false,
      source: "manual",
      client_tx_id: "tx-need-1",
      recurring_rule_id: null,
      created_at: `${TODAY}T06:00:00.000Z`,
      updated_at: `${TODAY}T06:00:00.000Z`,
      deleted_at: null,
    },
    {
      id: "tx-want-1",
      user_id: USER_ID,
      household_id: null,
      category_id: "cat-food",
      type: "expense",
      amount: "500.00",
      currency: "INR",
      item: "Dessert",
      note: null,
      tx_date: TODAY,
      tx_at: `${TODAY}T11:00:00.000Z`,
      need_want: "want",
      is_private: false,
      source: "manual",
      client_tx_id: "tx-want-1",
      recurring_rule_id: null,
      created_at: `${TODAY}T11:00:00.000Z`,
      updated_at: `${TODAY}T11:00:00.000Z`,
      deleted_at: null,
    },
  ];
}

function renderWrapped(ui: React.ReactElement) {
  return render(
    <ThemeProvider initialTheme="light" initialPalette="green">
      <I18nProvider initialLocale="en">{ui}</I18nProvider>
    </ThemeProvider>
  );
}

beforeEach(async () => {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: false,
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches: false,
      media: "(prefers-color-scheme: dark)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);

  const db = getLocalDb();
  await db.transactions.clear();
  await db.outbox.clear();
  await db.categories.clear();
  await db.settings.clear();
  await db.summaryCache.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Phase 3 Period Helpers, Savings Rate & Server-Summary Parity", () => {
  it("computes week ranges accurately across sunday, monday, and saturday week_start_day", () => {
    // 2026-12-06 is Sunday
    expect(getWeekRangeForDate("2026-12-06", "monday")).toEqual({
      weekStart: "2026-11-30",
      weekEnd: "2026-12-06",
    });
    expect(getWeekRangeForDate("2026-12-06", "sunday")).toEqual({
      weekStart: "2026-12-06",
      weekEnd: "2026-12-12",
    });
    expect(getWeekRangeForDate("2026-12-06", "saturday")).toEqual({
      weekStart: "2026-12-05",
      weekEnd: "2026-12-11",
    });
    expect(shiftPeriodAnchor("week", "2026-12-06", -1, "monday")).toBe("2026-11-23");
    expect(shiftPeriodAnchor("month", "2026-01-15", -1, "monday")).toBe("2025-12-01");
  });

  it("computes savings rate only when positive income exists", () => {
    expect(computeSavingsRate(BigInt(800000), BigInt(1000000))).toEqual({
      available: true,
      percentValue: 80,
      label: "80%",
    });
    expect(computeSavingsRate(BigInt(-50000), BigInt(0))).toEqual({
      available: false,
      percentValue: null,
      label: "-",
    });
  });

  it("uses server SQL summary cache cleanly even with >1,000 transactions while matching /today and /history totals", () => {
    // Simulate 1,200 transactions aggregated on the server while client only cached 2 recent rows
    const { weekStart, weekEnd } = getWeekRangeForDate(TODAY, "monday");
    const serverCache: LocalSummaryCache = {
      user_id: USER_ID,
      daily: [
        {
          period_date: TODAY,
          month_key: THIS_MONTH,
          total_in: "10000.00",
          total_out: "2000.00",
          balance: "8000.00",
          count: 15,
          needs_total: "1500.00",
          wants_total: "500.00",
          untagged_spend: "0.00",
          category_totals: [
            {
              category_id: "cat-food",
              total_in: "0.00",
              total_out: "2000.00",
              balance: "-2000.00",
              count: 14,
            },
          ],
        },
      ],
      weekly: [
        {
          week_start: weekStart,
          week_end: weekEnd,
          total_in: "50000.00",
          total_out: "12500.00",
          balance: "37500.00",
          count: 250,
          needs_total: "8500.00",
          wants_total: "4000.00",
          untagged_spend: "0.00",
          category_totals: [],
        },
      ],
      monthly: [
        {
          month_key: THIS_MONTH,
          month_start: `${THIS_MONTH}-01`,
          total_in: "120000.00",
          total_out: "45000.00",
          balance: "75000.00",
          count: 1200,
          needs_total: "30000.00",
          wants_total: "15000.00",
          untagged_spend: "0.00",
          category_totals: [
            {
              category_id: "cat-food",
              total_in: "0.00",
              total_out: "45000.00",
              balance: "-45000.00",
              count: 1180,
            },
          ],
        },
      ],
      categoryMonthly: [],
      updated_at: "2026-12-06T00:00:00.000Z",
    };

    const monthVm = buildPeriodViewModel({
      mode: "month",
      anchorDate: TODAY,
      todayDate: TODAY,
      weekStartDay: "monday",
      currency: "INR",
      locale: "en",
      summaryCache: serverCache,
      transactions: makeTransactions(), // Only 3 rows locally!
      categories: makeCategories(),
      pendingTransactionCount: 0,
    });

    // Reads full 1,200-transaction SQL summary cleanly instead of the 3 local rows
    expect(monthVm.usesServerSummary).toBe(true);
    expect(monthVm.totals.count).toBe(1200);
    expect(monthVm.totals.income).toBe("120000.00");
    expect(monthVm.totals.expense).toBe("45000.00");
    expect(monthVm.totals.net).toBe("75000.00");
    expect(monthVm.needsWants.needsMinor).toBe(BigInt(3000000));
    expect(monthVm.needsWants.wantsMinor).toBe(BigInt(1500000));

    // When offline / without serverCache, Day mode matches computePeriodTotals identically
    const offlineDayVm = buildPeriodViewModel({
      mode: "day",
      anchorDate: TODAY,
      todayDate: TODAY,
      weekStartDay: "monday",
      currency: "INR",
      locale: "en",
      summaryCache: null,
      transactions: makeTransactions(),
      categories: makeCategories(),
    });
    const bounds = getPeriodBounds("day", TODAY, "monday");
    const parityTotals = computePeriodTotals({
      transactions: makeTransactions(),
      currency: "INR",
      filter: { startDate: bounds.startDate, endDate: bounds.endDate },
    });
    expect(offlineDayVm.totals.net).toBe(parityTotals.net);
    expect(offlineDayVm.totals.income).toBe(parityTotals.income);
    expect(offlineDayVm.totals.expense).toBe(parityTotals.expense);
  });
});

describe("Dashboard Period Controls & Analytics Page UI", () => {
  it("switches Dashboard between Month, Week, and Day with Savings Rate and Needs vs Wants split", async () => {
    const db = getLocalDb();
    await db.settings.put(makeSettings());
    await db.categories.bulkPut(makeCategories());
    await db.transactions.bulkPut(makeTransactions());

    renderWrapped(
      <DashboardClient
        userId={USER_ID}
        userEmail="u@example.com"
        displayName="Asha"
        hasHousehold={false}
        initialSettings={makeSettings()}
        initialTransactions={makeTransactions()}
        initialCategories={makeCategories()}
      />
    );

    // Default Month view shows Total Balance = ₹8,000 (10,000 - 2,000), Savings rate 80%, Needs vs Wants
    await waitFor(() => {
      expect(screen.getAllByText("₹8,000").length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText(/Savings rate/i)).toBeInTheDocument();
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Needs vs Wants" })).toBeInTheDocument();
    expect(screen.getAllByText("Needs").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Wants").length).toBeGreaterThanOrEqual(1);

    // Switch to Week -> card titles update dynamically ("Spend this week", "This Week's Balance")
    fireEvent.click(screen.getByTestId("period-tab-week"));
    expect(screen.getByText("Spend this week")).toBeInTheDocument();
    expect(screen.getByText("This Week's Balance")).toBeInTheDocument();

    // Switch to Day -> "Today's Spend", "Today's Balance"
    fireEvent.click(screen.getByTestId("period-tab-day"));
    expect(screen.getByText("Today's Spend")).toBeInTheDocument();
    expect(screen.getByText("Today's Balance")).toBeInTheDocument();
  });

  it("renders Analytics Day timeline, Week comparison, Month bars, 6-month trend & MoM comparison table", async () => {
    const db = getLocalDb();
    await db.settings.put(makeSettings());
    await db.categories.bulkPut(makeCategories());
    await db.transactions.bulkPut(makeTransactions());

    renderWrapped(
      <AnalyticsClient
        userId={USER_ID}
        userEmail="u@example.com"
        displayName="Asha"
        hasHousehold={false}
        initialSettings={makeSettings()}
        initialTransactions={makeTransactions()}
        initialCategories={makeCategories()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("analytics-kpi-strip")).toHaveTextContent("₹10,000");
    });
    expect(screen.getByTestId("analytics-kpi-strip")).toHaveTextContent("₹2,000");
    expect(screen.getByTestId("analytics-kpi-strip")).toHaveTextContent("₹8,000");
    expect(screen.getByTestId("analytics-kpi-strip")).toHaveTextContent("80%");

    // 6-month trend & MoM table with "-" when baseline is zero
    expect(screen.getByText("6-month In, Out & Balance trend")).toBeInTheDocument();
    expect(screen.getByTestId("month-comparison-table")).toHaveTextContent("-");

    // Week view shows Daily bars & Week vs previous week card
    fireEvent.click(screen.getByTestId("period-tab-week"));
    expect(screen.getByText("Week vs previous week")).toBeInTheDocument();
    expect(screen.getByText("Week starts on Monday")).toBeInTheDocument();

    // Day view shows Day entries timeline with Groceries & Dessert
    fireEvent.click(screen.getByTestId("period-tab-day"));
    expect(screen.getByTestId("analytics-day-timeline")).toHaveTextContent("Groceries");
    expect(screen.getByTestId("analytics-day-timeline")).toHaveTextContent("Dessert");
  });

  it("never renders raw translation keys or duplicate date-picker text on /analytics or Dashboard across en, ta, and hi", async () => {
    const db = getLocalDb();
    await db.settings.put(makeSettings());
    await db.categories.bulkPut(makeCategories());
    await db.transactions.bulkPut(makeTransactions());

    const rawKeyRe = new RegExp(
      `\\b(${Object.keys(enMessages).join("|")})\\.[a-zA-Z0-9_.]+\\b`
    );

    for (const locale of ["en", "ta", "hi"] as const) {
      const settings = makeSettings({
        language: locale,
        palette: "gold",
        theme: "dark",
      });
      await db.settings.put(settings);

      const analyticsView = render(
        <ThemeProvider initialTheme="dark" initialPalette="gold">
          <I18nProvider initialLocale={locale}>
            <AnalyticsClient
              userId={USER_ID}
              userEmail="u@example.com"
              displayName="Asha"
              hasHousehold={false}
              initialSettings={settings}
              initialTransactions={makeTransactions()}
              initialCategories={makeCategories()}
              initialTodayDate={TODAY}
            />
          </I18nProvider>
        </ThemeProvider>
      );

      for (const tab of [
        "period-tab-month",
        "period-tab-week",
        "period-tab-day",
      ] as const) {
        fireEvent.click(screen.getByTestId(tab));
        await waitFor(() => {
          expect(screen.getByTestId("analytics-kpi-strip")).toBeInTheDocument();
        });
        const textContent = analyticsView.container.textContent ?? "";
        expect(textContent).not.toMatch(rawKeyRe);

        // Date/Month picker shows one label in a dedicated button with off-visual native input
        const pickerBtn = screen.getByTestId("period-picker-button");
        expect(pickerBtn).toHaveTextContent(/\S+/);
        expect(pickerBtn.querySelector("input")).toBeNull();
      }

      analyticsView.unmount();

      const dashView = render(
        <ThemeProvider initialTheme="dark" initialPalette="gold">
          <I18nProvider initialLocale={locale}>
            <DashboardClient
              userId={USER_ID}
              userEmail="u@example.com"
              displayName="Asha"
              hasHousehold={false}
              initialSettings={settings}
              initialTransactions={makeTransactions()}
              initialCategories={makeCategories()}
            />
          </I18nProvider>
        </ThemeProvider>
      );

      for (const tab of [
        "period-tab-month",
        "period-tab-week",
        "period-tab-day",
      ] as const) {
        fireEvent.click(screen.getByTestId(tab));
        await waitFor(() => {
          expect(screen.getByTestId(tab)).toHaveAttribute("aria-pressed", "true");
        });
        expect(dashView.container.textContent ?? "").not.toMatch(rawKeyRe);
      }

      dashView.unmount();
    }
  });
});
