// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import enMessages from "@/messages/en.json";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { MonthlyBudgetCard } from "@/components/dashboard/monthly-budget-card";
import { QuickActionsGrid } from "@/components/dashboard/quick-actions-grid";
import { DecisionPanelCard } from "@/components/dashboard/decision-panel-card";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { BudgetClient } from "@/components/decisions/budget-client";
import { GoalsClient } from "@/components/decisions/goals-client";
import { BalanceClient } from "@/components/decisions/balance-client";
import { DuesClient } from "@/components/decisions/dues-client";
import type { BudgetProgressItem } from "@/lib/decisions/budgets";
import type { Phase4WorkspaceBundle } from "@/lib/decisions/types";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import {
  getLocalDb,
  type LocalCategory,
  type LocalSettings,
  type LocalTransaction,
} from "@/lib/offline/db";

const routerPushMock = vi.fn();
const routerRefreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/budget",
  useRouter: () => ({
    push: routerPushMock,
    refresh: routerRefreshMock,
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const USER_ID = "user-phase4-ui";
const TODAY = getLocalDateKeyInTimezone(new Date(), "Asia/Kolkata");
const RAW_KEY_RE = new RegExp(
  `\\b(${Object.keys(enMessages).join("|")})\\.[a-zA-Z0-9_.]+\\b`
);

function makeSettings(locale: "en" | "ta" | "hi" = "en"): LocalSettings {
  return {
    user_id: USER_ID,
    language: locale,
    currency: "INR",
    number_format: "indian",
    timezone: "Asia/Kolkata",
    reminder_time: "18:00",
    reminder_enabled: false,
    weekly_summary_enabled: false,
    budget_alerts_enabled: true,
    due_reminders_enabled: true,
    due_reminder_days_before: [3, 1],
    week_start_day: "monday",
    theme: "light",
    palette: "green",
    text_size: "normal",
    monthly_income: null,
    monthly_savings_goal: null,
    onboarding_completed: true,
    active_household_id: null,
    updated_at: "2026-12-01T00:00:00.000Z",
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
  ];
}

function makeTransactions(): LocalTransaction[] {
  return [
    {
      id: "tx-inc",
      user_id: USER_ID,
      household_id: null,
      category_id: null,
      type: "income",
      amount: "20000.00",
      currency: "INR",
      item: "Salary",
      note: null,
      tx_date: TODAY,
      tx_at: `${TODAY}T04:00:00.000Z`,
      need_want: null,
      is_private: false,
      source: "manual",
      client_tx_id: "tx-inc",
      recurring_rule_id: null,
      created_at: `${TODAY}T04:00:00.000Z`,
      updated_at: `${TODAY}T04:00:00.000Z`,
      deleted_at: null,
    },
    {
      id: "tx-exp",
      user_id: USER_ID,
      household_id: null,
      category_id: "cat-food",
      type: "expense",
      amount: "8500.00",
      currency: "INR",
      item: "Groceries",
      note: null,
      tx_date: TODAY,
      tx_at: `${TODAY}T06:00:00.000Z`,
      need_want: "need",
      is_private: false,
      source: "manual",
      client_tx_id: "tx-exp",
      recurring_rule_id: null,
      created_at: `${TODAY}T06:00:00.000Z`,
      updated_at: `${TODAY}T06:00:00.000Z`,
      deleted_at: null,
    },
    {
      id: "tx-goal",
      user_id: USER_ID,
      household_id: null,
      category_id: null,
      goal_id: "g-1",
      type: "goal_transfer",
      amount: "5000.00",
      currency: "INR",
      item: "Emergency Fund",
      note: null,
      tx_date: TODAY,
      tx_at: `${TODAY}T08:00:00.000Z`,
      need_want: null,
      is_private: false,
      source: "manual",
      client_tx_id: "tx-goal",
      recurring_rule_id: null,
      created_at: `${TODAY}T08:00:00.000Z`,
      updated_at: `${TODAY}T08:00:00.000Z`,
      deleted_at: null,
    },
  ];
}

function makeDecisions(): Phase4WorkspaceBundle {
  return {
    budgets: [
      {
        id: "b-1",
        user_id: USER_ID,
        household_id: null,
        category_id: "cat-food",
        amount: "10000.00",
        period: "monthly",
        alert_80_enabled: true,
        alert_100_enabled: true,
        is_private: false,
        created_at: "",
        updated_at: "",
      },
    ],
    goals: [
      {
        id: "g-1",
        user_id: USER_ID,
        household_id: null,
        name: "Emergency Fund",
        goal_type: "emergency_fund",
        target_amount: "100000.00",
        current_amount: "25000.00",
        target_date: "2027-06-07",
        leftover_split_pct: 100,
        is_archived: false,
        is_private: false,
        created_at: "",
        updated_at: "",
      },
    ],
    plannedExpenses: [
      {
        id: "p-1",
        user_id: USER_ID,
        name: "Festival Shopping",
        amount: "2000.00",
        planned_date: TODAY,
        category_hint: null,
        notes: null,
        status: "planned",
        linked_transaction_id: null,
        created_at: "",
        updated_at: "",
      },
    ],
    loans: [
      {
        id: "l-1",
        user_id: USER_ID,
        name: "Gold Loan",
        loan_type: "gold",
        lender: "State Bank",
        principal_amount: "50000.00",
        annual_interest_rate: 10,
        emi_amount: "5000.00",
        paid_amount: "10000.00",
        due_date: TODAY,
        repeat_rule: "monthly",
        status: "active",
        notes: null,
        created_at: "",
        updated_at: "",
        rate_changes: [],
      },
    ],
    billsDues: [
      {
        id: "d-1",
        user_id: USER_ID,
        name: "Internet Bill",
        amount: "999.00",
        category_id: "cat-food",
        due_date: TODAY,
        repeat_rule: "monthly",
        status: "upcoming",
        paid_at: null,
        linked_transaction_id: null,
        notes: null,
        created_at: "",
        updated_at: "",
      },
    ],
  };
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
  await Promise.all([
    db.transactions.clear(),
    db.outbox.clear(),
    db.categories.clear(),
    db.settings.clear(),
    db.budgets.clear(),
    db.goals.clear(),
    db.plannedExpenses.clear(),
    db.loans.clear(),
    db.billsDues.clear(),
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Phase 4 Decision Tools UI & Component Parity", () => {
  it("renders QuickActionsGrid without Soon tags linking to /goals, /budget, and /balance", () => {
    render(
      <I18nProvider initialLocale="en">
        <QuickActionsGrid onAddTransaction={vi.fn()} />
      </I18nProvider>
    );

    expect(screen.queryByText("Soon")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Set Goal/i })).toHaveAttribute(
      "href",
      "/goals"
    );
    expect(screen.getByRole("link", { name: /Budget/i })).toHaveAttribute(
      "href",
      "/budget"
    );
    expect(screen.getByRole("link", { name: /Balance/i })).toHaveAttribute(
      "href",
      "/balance"
    );
  });

  it("renders MonthlyBudgetCard severity bars (<75% green, 75-100% orange, >100% red) and empty state link", () => {
    const { rerender } = render(
      <I18nProvider initialLocale="en">
        <MonthlyBudgetCard loading={false} error={false} onRetry={vi.fn()} items={[]} />
      </I18nProvider>
    );
    expect(screen.getByRole("link", { name: "Set a monthly budget" })).toHaveAttribute(
      "href",
      "/budget"
    );

    const items: BudgetProgressItem[] = [
      {
        id: "safe",
        categoryId: null,
        label: "Overall",
        icon: null,
        isOverall: true,
        limitMinor: BigInt(100000),
        limitDecimal: "1000.00",
        spentMinor: BigInt(50000),
        spentDecimal: "500.00",
        remainingMinor: BigInt(50000),
        remainingDecimal: "500.00",
        percentage: 50,
        clampedBarPct: 50,
        severity: "safe",
        reached80: false,
        reached100: false,
        alert80Enabled: true,
        alert100Enabled: true,
      },
      {
        id: "warn",
        categoryId: "c1",
        label: "Food",
        icon: "utensils",
        isOverall: false,
        limitMinor: BigInt(100000),
        limitDecimal: "1000.00",
        spentMinor: BigInt(85000),
        spentDecimal: "850.00",
        remainingMinor: BigInt(15000),
        remainingDecimal: "150.00",
        percentage: 85,
        clampedBarPct: 85,
        severity: "warn",
        reached80: true,
        reached100: false,
        alert80Enabled: true,
        alert100Enabled: true,
      },
      {
        id: "over",
        categoryId: "c2",
        label: "Rent",
        icon: "home",
        isOverall: false,
        limitMinor: BigInt(100000),
        limitDecimal: "1000.00",
        spentMinor: BigInt(120000),
        spentDecimal: "1200.00",
        remainingMinor: BigInt(-20000),
        remainingDecimal: "-200.00",
        percentage: 120,
        clampedBarPct: 100,
        severity: "over",
        reached80: false,
        reached100: true,
        alert80Enabled: true,
        alert100Enabled: true,
      },
    ];

    rerender(
      <I18nProvider initialLocale="en">
        <MonthlyBudgetCard
          loading={false}
          error={false}
          onRetry={vi.fn()}
          items={items}
        />
      </I18nProvider>
    );

    const bars = screen.getByTestId("dashboard-budget-bars");
    expect(bars.querySelector('[data-severity="safe"]')).toHaveClass("bg-budget-safe");
    expect(bars.querySelector('[data-severity="warn"]')).toHaveClass("bg-budget-warn");
    expect(bars.querySelector('[data-severity="over"]')).toHaveClass("bg-budget-over");
  });

  it("renders Dashboard with goal_transfer excluded from expense/net totals and Decision Panel links cleanly across en, ta, and hi", () => {
    for (const loc of ["en", "ta", "hi"] as const) {
      const settings = makeSettings(loc);
      const { container, unmount } = render(
        <ThemeProvider initialTheme="dark" initialPalette="gold">
          <I18nProvider initialLocale={loc}>
            <DashboardClient
              userId={USER_ID}
              userEmail="u@example.com"
              displayName="Asha"
              hasHousehold={false}
              initialSettings={settings}
              initialTransactions={makeTransactions()}
              initialCategories={makeCategories()}
              initialDecisions={makeDecisions()}
            />
          </I18nProvider>
        </ThemeProvider>
      );

      // Total net remains 20,000 - 8,500 = ₹11,500 even with ₹5,000 goal_transfer present
      expect(screen.getAllByText("₹11,500").length).toBeGreaterThanOrEqual(2);
      expect(screen.getByTestId("decision-panel-list")).toBeInTheDocument();
      expect(container.textContent ?? "").not.toMatch(RAW_KEY_RE);
      unmount();
    }
  });

  it("renders /budget, /goals, /balance, and /dues across en, ta, and hi with zero raw translation keys", () => {
    const decisions = makeDecisions();
    const cats = makeCategories();
    const txs = makeTransactions();

    for (const loc of ["en", "ta", "hi"] as const) {
      const settings = makeSettings(loc);
      const views = [
        <BudgetClient
          key="b"
          userId={USER_ID}
          userEmail="u@example.com"
          initialSettings={settings}
          initialTransactions={txs}
          initialCategories={cats}
          initialDecisions={decisions}
          initialTodayDate={TODAY}
        />,
        <GoalsClient
          key="g"
          userId={USER_ID}
          userEmail="u@example.com"
          initialSettings={settings}
          initialTransactions={txs}
          initialDecisions={decisions}
          initialTodayDate={TODAY}
        />,
        <BalanceClient
          key="bl"
          userId={USER_ID}
          userEmail="u@example.com"
          initialSettings={settings}
          initialTransactions={txs}
          initialDecisions={decisions}
          initialTodayDate={TODAY}
        />,
        <DuesClient
          key="d"
          userId={USER_ID}
          userEmail="u@example.com"
          initialSettings={settings}
          initialCategories={cats}
          initialDecisions={decisions}
          initialTodayDate={TODAY}
        />,
      ];

      for (const el of views) {
        const rendered = render(
          <ThemeProvider initialTheme="light" initialPalette="green">
            <I18nProvider initialLocale={loc}>{el}</I18nProvider>
          </ThemeProvider>
        );
        const walker = document.createTreeWalker(
          rendered.container,
          NodeFilter.SHOW_TEXT
        );
        const leafTexts: string[] = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
          if (node.textContent?.trim()) {
            leafTexts.push(node.textContent.trim());
          }
        }
        expect(leafTexts.join(" ")).not.toMatch(RAW_KEY_RE);
        rendered.unmount();
      }
    }

    render(
      <I18nProvider initialLocale="en">
        <DecisionPanelCard
          loading={false}
          error={false}
          insights={[
            {
              id: "i1",
              kind: "due_soon",
              title: "Internet Bill is due today",
              href: "/dues",
              tone: "danger",
            },
          ]}
          onRetry={vi.fn()}
        />
      </I18nProvider>
    );
    expect(
      screen.getByRole("link", { name: /Internet Bill is due today/i })
    ).toHaveAttribute("href", "/dues");
  });
});
