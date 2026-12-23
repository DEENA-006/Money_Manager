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
  computeOriginFromRect,
  runWithViewTransition,
} from "@/lib/motion/view-transition";
import { useChangedHighlight } from "@/lib/motion/use-changed-highlight";
import {
  RollingCurrency,
  RollingPercent,
  interpolateMinorAmount,
} from "@/components/motion/rolling-number";
import { PeriodControls } from "@/components/analytics/period-controls";
import { QuickAddForm } from "@/components/transactions/quick-add-form";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { SettingsClient } from "@/components/settings/settings-client";
import type { LocalCategory, LocalSettings } from "@/lib/offline/db";
import * as syncModule from "@/lib/offline/sync";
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

const USER_ID = "user-stage2-motion";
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

function ChangedHighlightHarness({
  signature,
  ready,
}: {
  signature: string;
  ready: boolean;
}) {
  const highlighted = useChangedHighlight(signature, ready, 600);
  return <div data-testid="changed-state">{highlighted ? "yes" : "no"}</div>;
}

describe("Stage 2 Core Interactions & Motion", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-motion");
    document.documentElement.removeAttribute("data-motion-pref");
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? false : false,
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
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it("interpolates minor-unit money values with integer BigInt precision (zero floating point drift)", () => {
    const start = BigInt(100000); // 1000.00
    const end = BigInt(255575); // 2555.75
    expect(interpolateMinorAmount(start, end, 0)).toBe(start);
    expect(interpolateMinorAmount(start, end, 1)).toBe(end);
    expect(interpolateMinorAmount(start, end, 0.5)).toBe(BigInt(177787));

    // Negative direction (overspent/balance drop)
    expect(interpolateMinorAmount(BigInt(50000), BigInt(-25000), 1)).toBe(
      BigInt(-25000)
    );
  });

  it("keeps single accessible screen-reader value, tabular-nums, skips first load, and respects Off / Reduced modes", () => {
    vi.useFakeTimers();

    // 1. Full mode: initial load shows final target immediately without rolling
    const { rerender, container } = render(
      <RollingCurrency
        value="1200.00"
        currency="INR"
        numberFormat="indian"
        locale="en"
        ready={false}
      />
    );
    const el = container.querySelector("span")!;
    expect(el.className).toContain("tabular-nums");
    expect(el).toHaveAttribute("aria-label", "₹1,200");

    // Revealing ready keeps value exact without rolling
    rerender(
      <RollingCurrency
        value="1200.00"
        currency="INR"
        numberFormat="indian"
        locale="en"
        ready={true}
      />
    );
    expect(el).toHaveTextContent("₹1,200");

    // Updating value rolls cleanly in full mode while keeping aria-label on exact final target
    rerender(
      <RollingCurrency
        value="2500.00"
        currency="INR"
        numberFormat="indian"
        locale="en"
        ready={true}
      />
    );
    expect(el).toHaveAttribute("aria-label", "₹2,500");
    // Only ONE element exists in DOM so RTL/screen readers never hear duplicate currency values
    expect(screen.getAllByLabelText("₹2,500")).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(650);
    });
    expect(el).toHaveTextContent("₹2,500");

    // 2. Reduced mode: short fade class without numeric roll
    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "reduced");
    cleanup();
    const reducedRender = render(<RollingPercent value={40} ready={true} />);
    const pctEl = reducedRender.container.querySelector("span")!;
    reducedRender.rerender(<RollingPercent value={65} ready={true} />);
    expect(pctEl).toHaveAttribute("aria-label", "65%");
    expect(pctEl).toHaveTextContent("65%");

    // 3. Off mode: zero motion, instant exact value
    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "off");
    cleanup();
    const offRender = render(
      <RollingCurrency
        value="100.00"
        currency="INR"
        numberFormat="indian"
        locale="en"
        ready={true}
      />
    );
    offRender.rerender(
      <RollingCurrency
        value="999.00"
        currency="INR"
        numberFormat="indian"
        locale="en"
        ready={true}
      />
    );
    expect(offRender.container.querySelector("span")).toHaveTextContent("₹999");
  });

  it("computes clamped origin coordinates and safely runs View Transitions or falls back when unsupported/off", () => {
    expect(computeOriginFromRect(null)).toEqual({ originX: "50%", originY: "50%" });
    expect(
      computeOriginFromRect(
        { left: 300, top: 700, width: 56, height: 56 },
        { width: 360, height: 780 }
      )
    ).toEqual({ originX: "91%", originY: "93%" });

    const docAny = document as unknown as {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    const origVt = docAny.startViewTransition;
    const vtSpy = vi.fn((cb: () => void) => {
      cb();
      return { finished: Promise.resolve() };
    });
    docAny.startViewTransition = vtSpy;

    const updateDom = vi.fn();
    runWithViewTransition("full", updateDom);
    expect(vtSpy).toHaveBeenCalledTimes(1);
    expect(updateDom).toHaveBeenCalledTimes(1);

    // Reduced / Off bypasses startViewTransition
    runWithViewTransition("reduced", updateDom);
    runWithViewTransition("off", updateDom);
    expect(vtSpy).toHaveBeenCalledTimes(1);
    expect(updateDom).toHaveBeenCalledTimes(3);

    docAny.startViewTransition = origVt;
  });

  it("activates useChangedHighlight only on post-load data changes and disables it under Off", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <ChangedHighlightHarness signature="100.00" ready={false} />
    );
    expect(screen.getByTestId("changed-state")).toHaveTextContent("no");

    rerender(<ChangedHighlightHarness signature="100.00" ready={true} />);
    expect(screen.getByTestId("changed-state")).toHaveTextContent("no");

    rerender(<ChangedHighlightHarness signature="250.00" ready={true} />);
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.getByTestId("changed-state")).toHaveTextContent("yes");

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(screen.getByTestId("changed-state")).toHaveTextContent("no");

    // Off disables change highlight glow
    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "off");
    cleanup();
    const offRender = render(
      <ChangedHighlightHarness signature="100.00" ready={true} />
    );
    offRender.rerender(<ChangedHighlightHarness signature="400.00" ready={true} />);
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(screen.getByTestId("changed-state")).toHaveTextContent("no");
  });

  it("slides PeriodControls active indicator via transform without layout shift and disables transform transition under Off", () => {
    const onModeChange = vi.fn();
    const { rerender } = render(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <PeriodControls
            mode="day"
            anchorDate="2026-12-06"
            todayDate="2026-12-06"
            weekStartDay="monday"
            locale="en"
            onModeChange={onModeChange}
            onAnchorChange={vi.fn()}
          />
        </I18nProvider>
      </ThemeProvider>
    );

    const indicator = screen.getByTestId("period-sliding-indicator");
    expect(indicator.style.transform).toBe("translateX(0%)");

    rerender(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <PeriodControls
            mode="month"
            anchorDate="2026-12-06"
            todayDate="2026-12-06"
            weekStartDay="monday"
            locale="en"
            onModeChange={onModeChange}
            onAnchorChange={vi.fn()}
          />
        </I18nProvider>
      </ThemeProvider>
    );
    expect(indicator.style.transform).toBe("translateX(200%)");

    window.localStorage.setItem(ANIMATION_STORAGE_KEY, "off");
    cleanup();
    render(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <PeriodControls
            mode="week"
            anchorDate="2026-12-06"
            todayDate="2026-12-06"
            weekStartDay="monday"
            locale="en"
            onModeChange={onModeChange}
            onAnchorChange={vi.fn()}
          />
        </I18nProvider>
      </ThemeProvider>
    );
    const offIndicator = screen.getByTestId("period-sliding-indicator");
    expect(offIndicator.style.transform).toBe("translateX(100%)");
    expect(offIndicator.style.transitionDuration).toBe("0ms");
  });

  it("morphs Save CTA into checkmark confirmation on QuickAddForm save and shows updated motion hint in English/Tamil/Hindi", async () => {
    const mockSave = vi
      .spyOn(syncModule, "saveTransactionOfflineFirst")
      .mockResolvedValue({
        ok: true,
        queuedOffline: false,
        transaction: {
          id: "tx-saved-1",
          user_id: USER_ID,
          household_id: null,
          category_id: "cat-food",
          type: "expense",
          amount: "250.00",
          currency: "INR",
          item: "Lunch",
          note: null,
          tx_date: "2026-12-06",
          tx_at: "2026-12-06T08:00:00.000Z",
          need_want: "need",
          is_private: false,
          source: "manual",
          client_tx_id: "tx-saved-1",
          recurring_rule_id: null,
          import_batch_id: null,
          deleted_at: null,
          created_at: "2026-12-06T08:00:00Z",
          updated_at: "2026-12-06T08:00:00Z",
        },
      });

    render(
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

    const amountInput = screen.getByLabelText("Amount");
    fireEvent.change(amountInput, { target: { value: "250" } });
    fireEvent.click(screen.getByRole("button", { name: "Food" }));
    fireEvent.click(screen.getByTestId("quick-add-save-btn"));

    await waitFor(() => {
      expect(mockSave).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(screen.getByTestId("quick-add-save-btn")).toHaveAttribute(
        "data-save-state",
        "success"
      );
      expect(screen.getByTestId("quick-add-save-btn")).toHaveTextContent("Saved");
    });

    cleanup();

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
    expect(screen.getByText(enMessages.settings.animationsHint)).toBeInTheDocument();

    // Parity across EN, TA, HI for new Stage 2 keys
    expect(enMessages.add.savedConfirmLabel.length).toBeGreaterThan(0);
    expect(taMessages.add.savedConfirmLabel.length).toBeGreaterThan(0);
    expect(hiMessages.add.savedConfirmLabel.length).toBeGreaterThan(0);
    expect(taMessages.settings.animationsHint.length).toBeGreaterThan(20);
    expect(hiMessages.settings.animationsHint.length).toBeGreaterThan(20);
  });
});
