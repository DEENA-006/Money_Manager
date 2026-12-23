// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  ANIMATION_STORAGE_KEY,
  MOTION_DURATIONS,
  getMotionDurationMs,
  resolveMotionMode,
} from "@/lib/motion/tokens";
import { useMotion } from "@/lib/motion/use-motion";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { SettingsClient } from "@/components/settings/settings-client";
import { QuickAddForm } from "@/components/transactions/quick-add-form";
import { BudgetClient } from "@/components/decisions/budget-client";
import { GoalsClient } from "@/components/decisions/goals-client";
import {
  DashboardSkeleton,
  HistorySkeleton,
  QuickAddSkeleton,
  TodaySkeleton,
} from "@/components/ui/skeletons";
import { MonthlyBudgetCard } from "@/components/dashboard/monthly-budget-card";
import type { BudgetProgressItem } from "@/lib/decisions/budgets";
import type { LocalCategory, LocalSettings } from "@/lib/offline/db";
import type { Phase4WorkspaceBundle } from "@/lib/decisions/types";

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const USER_ID = "user-stage1-motion";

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
  {
    id: "cat-salary",
    user_id: USER_ID,
    household_id: null,
    system_key: "salary",
    name: "Salary",
    is_custom_name: false,
    icon: "banknote",
    type: "income",
    is_hidden: false,
    sort_order: 2,
    updated_at: "2026-12-01T00:00:00Z",
  },
];

function MotionHarness() {
  const m = useMotion();
  return (
    <div>
      <span data-testid="motion-pref">{m.preference}</span>
      <span data-testid="motion-mode">{m.mode}</span>
      <span data-testid="motion-durations">
        {`${m.durations.fast}-${m.durations.base}-${m.durations.slow}`}
      </span>
      <button type="button" onClick={() => m.setPreference("off")}>
        set-off
      </button>
      <button type="button" onClick={() => m.setPreference("reduced")}>
        set-reduced
      </button>
      <button type="button" onClick={() => m.setPreference("full")}>
        set-full
      </button>
    </div>
  );
}

describe("Stage 1 Motion Foundation, Fitts & Von Restorff", () => {
  let mockReducedMotion = false;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-motion");
    document.documentElement.removeAttribute("data-motion-pref");
    mockReducedMotion = false;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? mockReducedMotion : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("exposes expected duration tokens and resolves full / reduced / off modes correctly", () => {
    expect(MOTION_DURATIONS).toEqual({ fast: 120, base: 220, slow: 360 });
    expect(resolveMotionMode({ preference: "full", osReducedMotion: false })).toBe(
      "full"
    );
    expect(resolveMotionMode({ preference: "full", osReducedMotion: true })).toBe(
      "reduced"
    );
    expect(resolveMotionMode({ preference: "reduced", osReducedMotion: false })).toBe(
      "reduced"
    );
    expect(resolveMotionMode({ preference: "off", osReducedMotion: false })).toBe(
      "off"
    );
    expect(resolveMotionMode({ preference: "off", osReducedMotion: true })).toBe("off");

    expect(getMotionDurationMs("full", "slow")).toBe(360);
    expect(getMotionDurationMs("reduced", "slow")).toBe(120);
    expect(getMotionDurationMs("off", "base")).toBe(0);
  });

  it("syncs useMotion and data-motion attribute across device preference and OS reduced-motion", () => {
    mockReducedMotion = true;
    render(<MotionHarness />);

    expect(screen.getByTestId("motion-pref")).toHaveTextContent("full");
    expect(screen.getByTestId("motion-mode")).toHaveTextContent("reduced");
    expect(screen.getByTestId("motion-durations")).toHaveTextContent("120-120-120");
    expect(document.documentElement.getAttribute("data-motion")).toBe("reduced");

    fireEvent.click(screen.getByText("set-off"));
    expect(screen.getByTestId("motion-pref")).toHaveTextContent("off");
    expect(screen.getByTestId("motion-mode")).toHaveTextContent("off");
    expect(screen.getByTestId("motion-durations")).toHaveTextContent("0-0-0");
    expect(window.localStorage.getItem(ANIMATION_STORAGE_KEY)).toBe("off");
    expect(document.documentElement.getAttribute("data-motion")).toBe("off");
  });

  it("persists device-local Animations: Full / Reduced / Off in Settings without hitting the DB", async () => {
    render(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <SettingsClient
            userId={USER_ID}
            userEmail="u@example.com"
            initialSettings={SETTINGS}
          />
        </I18nProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByTestId("settings-hub-appearance"));
    const select = screen.getByTestId(
      "settings-animations-select"
    ) as HTMLSelectElement;
    expect(select.value).toBe("full");

    fireEvent.change(select, { target: { value: "off" } });
    await waitFor(() => {
      expect(window.localStorage.getItem(ANIMATION_STORAGE_KEY)).toBe("off");
      expect(document.documentElement.getAttribute("data-motion")).toBe("off");
    });

    fireEvent.change(select, { target: { value: "reduced" } });
    await waitFor(() => {
      expect(window.localStorage.getItem(ANIMATION_STORAGE_KEY)).toBe("reduced");
      expect(document.documentElement.getAttribute("data-motion")).toBe("reduced");
    });
  });

  it("renders layout-matching skeletons cleanly with no raw spinners", () => {
    const { container } = render(
      <div>
        <DashboardSkeleton />
        <QuickAddSkeleton />
        <TodaySkeleton />
        <HistorySkeleton />
      </div>
    );
    expect(container.querySelectorAll("[aria-busy='true']").length).toBe(4);
    expect(container.querySelector(".animate-spin")).toBeNull();
  });

  it("enforces >=48px tile/chip classes, single gold primary Save CTA and interruptible overlays in QuickAddForm", () => {
    const { container } = render(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <QuickAddForm
            mode="page"
            userId={USER_ID}
            settings={SETTINGS}
            categories={CATEGORIES}
            shortcuts={[]}
            transactions={[]}
            hasHousehold={false}
            onTransactionSaved={vi.fn()}
            onTransactionRemoved={vi.fn()}
            onShortcutCreated={vi.fn()}
            onShortcutDeleted={vi.fn()}
          />
        </I18nProvider>
      </ThemeProvider>
    );

    const chip10 = screen.getByRole("button", { name: "+10" });
    expect(chip10.className).toContain("min-h-12");

    const foodTile = screen.getByRole("button", { name: "Food" });
    expect(foodTile.className).toContain("min-h-14");

    const todayChip = screen.getByRole("button", { name: "Today" });
    expect(todayChip.className).toContain("min-h-12");

    const goldButtons = container.querySelectorAll(".btn-gold-gradient");
    expect(goldButtons.length).toBe(1);
    expect(goldButtons[0]?.textContent).toContain("Save");
  });

  it("highlights over-budget categories on MonthlyBudgetCard and BudgetClient, and 'Recommended' split on GoalsClient", () => {
    const overBudgetItem: BudgetProgressItem = {
      id: "b-food",
      categoryId: "cat-food",
      label: "Food",
      icon: "utensils",
      isOverall: false,
      limitMinor: BigInt(100000),
      spentMinor: BigInt(125000),
      remainingMinor: BigInt(-25000),
      limitDecimal: "1000.00",
      spentDecimal: "1250.00",
      remainingDecimal: "-250.00",
      percentage: 125,
      clampedBarPct: 100,
      severity: "over",
      alert80Enabled: true,
      alert100Enabled: true,
      reached80: true,
      reached100: true,
    };

    render(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <MonthlyBudgetCard
            loading={false}
            error={false}
            onRetry={vi.fn()}
            items={[overBudgetItem]}
            currency="INR"
            numberFormat="indian"
            locale="en"
          />
        </I18nProvider>
      </ThemeProvider>
    );
    expect(screen.getByText("Over budget")).toBeInTheDocument();
    cleanup();

    const bundle: Phase4WorkspaceBundle = {
      budgets: [
        {
          id: "b-food",
          user_id: USER_ID,
          household_id: null,
          category_id: "cat-food",
          period: "monthly",
          amount: "1000.00",
          alert_80_enabled: true,
          alert_100_enabled: true,
          is_private: false,
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
      goals: [
        {
          id: "g-emerg",
          user_id: USER_ID,
          household_id: null,
          name: "Emergency Fund",
          goal_type: "emergency_fund",
          target_amount: "50000.00",
          current_amount: "10000.00",
          target_date: "2027-06-01",
          leftover_split_pct: 70,
          is_archived: false,
          is_private: false,
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
      plannedExpenses: [],
      loans: [],
      billsDues: [],
      unusualAlerts: [],
    };

    const budgetRender = render(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <BudgetClient
            userId={USER_ID}
            userEmail="u@example.com"
            initialSettings={SETTINGS}
            initialDecisions={bundle}
            initialCategories={CATEGORIES}
            initialTransactions={[
              {
                id: "tx-over",
                user_id: USER_ID,
                household_id: null,
                category_id: "cat-food",
                goal_id: null,
                type: "expense",
                amount: "1250.00",
                currency: "INR",
                item: "Groceries",
                note: null,
                tx_date: new Date().toISOString().slice(0, 10),
                tx_at: new Date().toISOString(),
                need_want: "need",
                is_private: false,
                source: "manual",
                client_tx_id: "c1",
                recurring_rule_id: null,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                deleted_at: null,
              },
            ]}
          />
        </I18nProvider>
      </ThemeProvider>
    );
    expect(screen.getByTestId("over-budget-highlight-badge")).toHaveTextContent(
      "Over budget"
    );
    expect(
      budgetRender.container.querySelectorAll("main .btn-gold-gradient").length
    ).toBe(1);
    cleanup();

    const goalsRender = render(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <GoalsClient
            userId={USER_ID}
            userEmail="u@example.com"
            initialSettings={SETTINGS}
            initialDecisions={bundle}
            initialTransactions={[
              {
                id: "tx-inc",
                user_id: USER_ID,
                household_id: null,
                category_id: "cat-salary",
                goal_id: null,
                type: "income",
                amount: "10000.00",
                currency: "INR",
                item: "Salary",
                note: null,
                tx_date: new Date().toISOString().slice(0, 10),
                tx_at: new Date().toISOString(),
                need_want: null,
                is_private: false,
                source: "manual",
                client_tx_id: "c2",
                recurring_rule_id: null,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                deleted_at: null,
              },
            ]}
          />
        </I18nProvider>
      </ThemeProvider>
    );
    expect(screen.getByTestId("recommended-leftover-banner")).toBeInTheDocument();
    expect(screen.getByTestId("recommended-goal-split-badge")).toHaveTextContent(
      "Recommended"
    );
    expect(
      goalsRender.container.querySelectorAll("main .btn-gold-gradient").length
    ).toBe(1);
  });
});
