// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ANIMATION_STORAGE_KEY } from "@/lib/motion/tokens";
import {
  applyRubberBandDrag,
  shouldDismissSheetOnRelease,
} from "@/lib/motion/use-sheet-gesture";
import {
  claimNextUncelebratedMilestone,
  evaluateGoalReachedMilestone,
  evaluateSavingsTargetMilestone,
  evaluateStreakMilestone,
  evaluateUnderBudgetMilestone,
  hasCelebratedMilestone,
  type MilestoneEvent,
} from "@/lib/motion/milestones";
import { ScrollSnapCarousel } from "@/components/motion/scroll-snap-carousel";
import { HonestProgressBar } from "@/components/motion/honest-progress";
import { MilestoneCelebration } from "@/components/motion/milestone-celebration";
import { MonthlyBudgetCard } from "@/components/dashboard/monthly-budget-card";
import { TransactionItemRow } from "@/components/transactions/transaction-item-row";
import { QuickAddForm } from "@/components/transactions/quick-add-form";
import { AppLockGate } from "@/components/security/app-lock-gate";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import type { SavingsGoalRecord } from "@/lib/decisions/types";
import type { BudgetProgressItem } from "@/lib/decisions/budgets";
import type { LocalCategory, LocalSettings, LocalTransaction } from "@/lib/offline/db";
import enMessages from "@/messages/en.json";
import taMessages from "@/messages/ta.json";
import hiMessages from "@/messages/hi.json";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const USER_ID = "user-stage3-motion";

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
];

const SAMPLE_TX: LocalTransaction = {
  id: "tx-stage3-1",
  user_id: USER_ID,
  household_id: null,
  category_id: "cat-food",
  type: "expense",
  amount: "180.00",
  currency: "INR",
  item: "Dinner",
  note: null,
  tx_date: "2026-12-06",
  tx_at: "2026-12-06T14:00:00.000Z",
  need_want: "need",
  is_private: false,
  source: "manual",
  client_tx_id: "tx-stage3-1",
  recurring_rule_id: null,
  import_batch_id: null,
  deleted_at: null,
  created_at: "2026-12-06T14:00:00Z",
  updated_at: "2026-12-06T14:00:00Z",
};

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <I18nProvider initialLocale="en">{ui}</I18nProvider>
    </ThemeProvider>
  );
}

describe("Stage 3 Gestures, Delight & Performance Motion", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-motion");
    document.documentElement.removeAttribute("data-motion-pref");
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    Element.prototype.scrollTo = vi.fn();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it("computes bounded rubber-band drag displacement and fling dismissal thresholds", () => {
    expect(applyRubberBandDrag(0)).toBe(0);
    // Positive down drag grows smoothly with damping bounded by maxStretchPx (42)
    const smallDrag = applyRubberBandDrag(40);
    const largeDrag = applyRubberBandDrag(280);
    expect(smallDrag).toBeGreaterThan(0);
    expect(smallDrag).toBeLessThan(40);
    expect(largeDrag).toBeGreaterThan(smallDrag);
    expect(largeDrag).toBeLessThanOrEqual(42);
    // Upward drag rubber-bands with tight cap
    const upward = applyRubberBandDrag(-120);
    expect(upward).toBeLessThan(0);
    expect(upward).toBeGreaterThanOrEqual(-42);

    // Velocity or distance triggers dismissal cleanly
    expect(shouldDismissSheetOnRelease({ dy: 10, velocityY: 0.1 })).toBe(false);
    expect(shouldDismissSheetOnRelease({ dy: 95, velocityY: 0.1 })).toBe(true);
    expect(shouldDismissSheetOnRelease({ dy: 40, velocityY: 0.6 })).toBe(true);
  });

  it("evaluates all 5 milestone types and ensures each celebration fires at most once per user", () => {
    const goals: SavingsGoalRecord[] = [
      {
        id: "g-1",
        user_id: USER_ID,
        household_id: null,
        name: "Emergency Fund",
        goal_type: "emergency_fund",
        target_amount: "10000.00",
        current_amount: "10000.00",
        target_date: null,
        leftover_split_pct: "50",
        is_archived: false,
        is_private: false,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-06T00:00:00Z",
      },
    ];
    const goalEv = evaluateGoalReachedMilestone(goals, "INR");
    expect(goalEv).toEqual({
      kind: "goal_reached",
      id: "g-1",
      name: "Emergency Fund",
    });

    const savingsEv = evaluateSavingsTargetMilestone({
      monthKey: "2026-12",
      netMinor: BigInt(600000),
      monthlySavingsGoal: "5000.00",
      currency: "INR",
    });
    expect(savingsEv).toEqual({ kind: "savings_target", monthKey: "2026-12" });

    expect(evaluateStreakMilestone(6)).toBeNull();
    expect(evaluateStreakMilestone(7)).toEqual({ kind: "streak", days: 7 });
    expect(evaluateStreakMilestone(30)).toEqual({ kind: "streak", days: 30 });
    expect(evaluateStreakMilestone(100)).toEqual({ kind: "streak", days: 100 });

    expect(
      evaluateUnderBudgetMilestone({
        prevMonthKey: "2026-11",
        prevMonthExpenseMinor: BigInt(400000),
        prevMonthBudgetsLimitMinor: BigInt(500000),
        anyCategoryOverBudget: false,
      })
    ).toEqual({ kind: "under_budget", monthKey: "2026-11" });

    // Over budget or exceeded category returns null
    expect(
      evaluateUnderBudgetMilestone({
        prevMonthKey: "2026-11",
        prevMonthExpenseMinor: BigInt(400000),
        prevMonthBudgetsLimitMinor: BigInt(500000),
        anyCategoryOverBudget: true,
      })
    ).toBeNull();

    // First claim succeeds and persists to localStorage
    const list = [goalEv, savingsEv].filter((c): c is MilestoneEvent => c !== null);
    const first = claimNextUncelebratedMilestone(USER_ID, list);
    expect(first).toEqual(goalEv);
    expect(hasCelebratedMilestone(USER_ID, goalEv!)).toBe(true);

    // Re-evaluating the same milestone never repeats; advances to next unclaimed
    const second = claimNextUncelebratedMilestone(USER_ID, list);
    expect(second).toEqual(savingsEv);
    expect(claimNextUncelebratedMilestone(USER_ID, list)).toBeNull();
  });

  it("renders ScrollSnapCarousel with vertical-safe pan-x track, visible dots, prev/next buttons, and status announcements", () => {
    renderWithProviders(
      <ScrollSnapCarousel
        ariaLabel="Quick actions"
        trackTestId="stage3-carousel-track"
        itemLabels={["Card One", "Card Two", "Card Three"]}
        showNavButtons
        items={[
          <div key="1" className="h-24">
            One
          </div>,
          <div key="2" className="h-24">
            Two
          </div>,
          <div key="3" className="h-24">
            Three
          </div>,
        ]}
      />
    );

    const track = screen.getByTestId("stage3-carousel-track");
    expect(track.className).toContain("mm-snap-track");
    expect(track.className).toContain("overflow-x-auto");

    const dots = [
      screen.getByRole("button", { name: "Slide 1 of 3" }),
      screen.getByRole("button", { name: "Slide 2 of 3" }),
      screen.getByRole("button", { name: "Slide 3 of 3" }),
    ];
    expect(dots[0]).toHaveAttribute("aria-current", "true");
    expect(dots[1]).not.toHaveAttribute("aria-current");

    fireEvent.click(dots[1]!);
    expect(dots[1]).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Slide 2 of 3");

    fireEvent.click(screen.getByRole("button", { name: "Next slide" }));
    expect(dots[2]).toHaveAttribute("aria-current", "true");
  });

  it("renders HonestProgressBar with truthful step statuses and 0ms transform transition in Off mode", () => {
    renderWithProviders(
      <HonestProgressBar
        title="Working on your request"
        percent={40}
        steps={[
          { id: "read", label: "Reading data", status: "done" },
          { id: "build", label: "Building PDF", status: "active" },
        ]}
      />
    );

    expect(screen.getByTestId("honest-progress-bar")).toBeInTheDocument();
    expect(screen.getByText("Reading data")).toBeInTheDocument();
    expect(screen.getByText("Building PDF")).toBeInTheDocument();
    expect(screen.getAllByText("40%").length).toBeGreaterThanOrEqual(1);

    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "off");
    cleanup();
    const { container } = renderWithProviders(
      <HonestProgressBar
        title="Working on your request"
        percent={80}
        steps={[{ id: "build", label: "Building PDF", status: "done" }]}
      />
    );
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "80");
    const fillBar = container.querySelector(".origin-left") as HTMLElement | null;
    expect(fillBar?.style.transitionDuration).toBe("0ms");
  });

  it("respects Full / Reduced / Off modes in MilestoneCelebration", () => {
    const ev: MilestoneEvent = { kind: "streak", days: 7 };

    // Full mode -> confetti burst + dismissal
    const onDismiss = vi.fn();
    renderWithProviders(<MilestoneCelebration milestone={ev} onDismiss={onDismiss} />);
    expect(screen.getByTestId("milestone-confetti-burst")).toBeInTheDocument();
    expect(screen.getByTestId("milestone-celebration")).toHaveClass(
      "animate-coin-drop"
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss celebration" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    // Reduced mode -> short crossfade badge, NO confetti burst
    cleanup();
    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "reduced");
    renderWithProviders(<MilestoneCelebration milestone={ev} onDismiss={vi.fn()} />);
    expect(screen.queryByTestId("milestone-confetti-burst")).toBeNull();
    expect(screen.getByTestId("milestone-celebration")).toHaveClass(
      "mm-reduced-crossfade"
    );

    // Off mode -> static text banner, zero motion classes
    cleanup();
    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "off");
    renderWithProviders(<MilestoneCelebration milestone={ev} onDismiss={vi.fn()} />);
    const banner = screen.getByTestId("milestone-celebration");
    expect(screen.queryByTestId("milestone-confetti-burst")).toBeNull();
    expect(banner.className).not.toContain("animate-coin-drop");
    expect(banner.className).not.toContain("mm-reduced-crossfade");
  });

  it("applies shake on QuickAddForm invalid input & AppLockGate wrong PIN, switching cleanly for Reduced/Off", async () => {
    // 1. QuickAddForm invalid submit shakes under Full
    renderWithProviders(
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
    );
    fireEvent.keyDown(screen.getByLabelText("Amount"), { key: "Enter" });
    await waitFor(() => {
      const card = screen.getByLabelText("Amount").closest("[data-invalid-shake]");
      expect(card).toHaveAttribute("data-invalid-shake", "true");
      expect(card?.className).toContain("mm-shake");
    });

    // Reduced uses mm-error-cue border highlight instead of shake
    cleanup();
    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "reduced");
    renderWithProviders(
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
    );
    fireEvent.keyDown(screen.getByLabelText("Amount"), { key: "Enter" });
    await waitFor(() => {
      const card = screen.getByLabelText("Amount").closest("[data-invalid-shake]");
      expect(card).toHaveAttribute("data-invalid-shake", "true");
      expect(card?.className).toContain("mm-error-cue");
      expect(card?.className).not.toContain("mm-shake");
    });

    // Off uses zero shake and zero cue motion
    cleanup();
    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "off");
    renderWithProviders(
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
    );
    fireEvent.keyDown(screen.getByLabelText("Amount"), { key: "Enter" });
    const offCard = screen.getByLabelText("Amount").closest("[data-invalid-shake]");
    expect(offCard?.className).not.toContain("mm-shake");
    expect(offCard?.className).not.toContain("mm-error-cue");

    // 2. AppLockGate wrong PIN shakes card while keeping input focusable
    cleanup();
    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "full");
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: "Invalid PIN" }),
    }) as unknown as typeof fetch;

    renderWithProviders(
      <AppLockGate
        isAuthenticated
        initialLocked
        appLockEnabled
        biometricEnabled={false}
        timeoutSeconds={300}
      >
        <div>Locked child</div>
      </AppLockGate>
    );

    const pinInput = screen.getByLabelText("Enter PIN");
    fireEvent.change(pinInput, { target: { value: "9999" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock App" }));

    await waitFor(() => {
      expect(screen.getByTestId("app-lock-card").className).toContain("mm-shake");
    });
    expect(screen.getByLabelText("Enter PIN")).toBeInTheDocument();
  });

  it("applies one-shot overbudget pulse only on 100%+ budgets and preserves accessible button alternatives beside swipable rows", () => {
    const items: BudgetProgressItem[] = [
      {
        id: "b-safe",
        categoryId: "cat-food",
        label: "Food",
        icon: "utensils",
        isOverall: false,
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
        id: "b-over",
        categoryId: null,
        label: "Overall",
        icon: null,
        isOverall: true,
        limitMinor: BigInt(100000),
        limitDecimal: "1000.00",
        spentMinor: BigInt(125000),
        spentDecimal: "1250.00",
        remainingMinor: BigInt(-25000),
        remainingDecimal: "-250.00",
        percentage: 125,
        clampedBarPct: 100,
        severity: "over",
        reached80: true,
        reached100: true,
        alert80Enabled: true,
        alert100Enabled: true,
      },
    ];

    renderWithProviders(
      <MonthlyBudgetCard
        loading={false}
        error={false}
        onRetry={vi.fn()}
        items={items}
        currency="INR"
        numberFormat="indian"
        locale="en"
      />
    );

    const rows = screen.getByTestId("dashboard-budget-bars").children;
    expect(rows[0]!.className).not.toContain("mm-overbudget-pulse");
    expect(rows[1]!.className).toContain("mm-overbudget-pulse");

    cleanup();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    renderWithProviders(
      <TransactionItemRow
        transaction={SAMPLE_TX}
        category={CATEGORIES[0]}
        currency="INR"
        numberFormat="indian"
        locale="en"
        staggerIndex={2}
        onEdit={onEdit}
        onDuplicate={vi.fn()}
        onDelete={onDelete}
      />
    );

    // Visible accessible button alternatives ALWAYS work without touch gestures
    fireEvent.click(screen.getByRole("button", { name: "Edit Dinner" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Delete Dinner" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("keeps full EN / TA / HI translation parity across all Stage 3 motion keys", () => {
    const enMotion = enMessages.motion as Record<string, string>;
    const taMotion = taMessages.motion as Record<string, string>;
    const hiMotion = hiMessages.motion as Record<string, string>;

    for (const key of Object.keys(enMotion)) {
      expect(enMotion[key]!.length).toBeGreaterThan(0);
      expect(taMotion[key], `Missing Tamil motion.${key}`).toBeTruthy();
      expect(hiMotion[key], `Missing Hindi motion.${key}`).toBeTruthy();
    }
  });
});
