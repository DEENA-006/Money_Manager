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
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { TodayClient } from "@/components/transactions/today-client";
import { HistoryClient } from "@/components/transactions/history-client";
import { SettingsClient } from "@/components/settings/settings-client";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { shiftMonthKey } from "@/lib/dashboard/aggregations";
import {
  getLocalDb,
  type LocalCategory,
  type LocalSettings,
  type LocalTransaction,
} from "@/lib/offline/db";

const routerPushMock = vi.fn();
const routerRefreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    push: routerPushMock,
    refresh: routerRefreshMock,
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const USER_ID = "user-dashboard-test-1";
const TODAY = getLocalDateKeyInTimezone(new Date(), "Asia/Kolkata");
const THIS_MONTH = TODAY.slice(0, 7);
const PREV_MONTH = shiftMonthKey(THIS_MONTH, -1);

function makeSettings(): LocalSettings {
  return {
    user_id: USER_ID,
    language: "en",
    currency: "INR",
    number_format: "auto",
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
      id: "tx-cur-inc",
      user_id: USER_ID,
      household_id: null,
      category_id: "cat-salary",
      type: "income",
      amount: "10000.00",
      currency: "INR",
      item: "Monthly Pay",
      note: null,
      tx_date: `${THIS_MONTH}-01`,
      tx_at: `${THIS_MONTH}-01T05:00:00.000Z`,
      need_want: null,
      is_private: false,
      source: "manual",
      client_tx_id: "tx-cur-inc",
      recurring_rule_id: null,
      created_at: `${THIS_MONTH}-01T05:00:00.000Z`,
      updated_at: `${THIS_MONTH}-01T05:00:00.000Z`,
      deleted_at: null,
    },
    {
      id: "tx-cur-exp-today",
      user_id: USER_ID,
      household_id: null,
      category_id: "cat-food",
      type: "expense",
      amount: "500.00",
      currency: "INR",
      item: "Dinner",
      note: null,
      tx_date: TODAY,
      tx_at: `${TODAY}T14:00:00.000Z`,
      need_want: "want",
      is_private: false,
      source: "manual",
      client_tx_id: "tx-cur-exp-today",
      recurring_rule_id: null,
      created_at: `${TODAY}T14:00:00.000Z`,
      updated_at: `${TODAY}T14:00:00.000Z`,
      deleted_at: null,
    },
    {
      id: "tx-prev-inc",
      user_id: USER_ID,
      household_id: null,
      category_id: "cat-salary",
      type: "income",
      amount: "5000.00",
      currency: "INR",
      item: "Prev Pay",
      note: null,
      tx_date: `${PREV_MONTH}-10`,
      tx_at: `${PREV_MONTH}-10T05:00:00.000Z`,
      need_want: null,
      is_private: false,
      source: "manual",
      client_tx_id: "tx-prev-inc",
      recurring_rule_id: null,
      created_at: `${PREV_MONTH}-10T05:00:00.000Z`,
      updated_at: `${PREV_MONTH}-10T05:00:00.000Z`,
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
  window.localStorage.clear();
  window.sessionStorage.clear();
  routerPushMock.mockReset();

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
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Moneymate Dashboard UI, Empty States, Theme Switcher & Totals Parity", () => {
  it("renders friendly empty states across all widgets for a brand new user with zero errors", async () => {
    renderWrapped(
      <DashboardClient
        userId={USER_ID}
        userEmail="newuser@example.com"
        displayName="Asha Devi"
        hasHousehold={false}
        initialSettings={makeSettings()}
        initialTransactions={[]}
        initialCategories={makeCategories()}
      />
    );

    expect(
      screen.getByRole("heading", { name: "Plan Today, Secure Tomorrow" })
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Asha Devi/).length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByRole("link", { name: "Set a monthly budget" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Log expenses this month to see your spending breakdown/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No transactions yet. Log your first entry in seconds/i)
    ).toBeInTheDocument();
    expect(screen.queryAllByText(/\b(Infinity|NaN)\b/)).toHaveLength(0);
    expect(screen.getAllByText("-").length).toBeGreaterThanOrEqual(1);
  });

  it("displays real aggregates matching /today and /history and updates live on Top Bar search + QuickAddSheet", async () => {
    const db = getLocalDb();
    await db.settings.put(makeSettings());
    await db.categories.bulkPut(makeCategories());
    await db.transactions.bulkPut(makeTransactions());

    renderWrapped(
      <DashboardClient
        userId={USER_ID}
        userEmail="maya@example.com"
        displayName="Maya"
        hasHousehold={false}
        initialSettings={makeSettings()}
        initialTransactions={makeTransactions()}
        initialCategories={makeCategories()}
      />
    );

    // Monthly net = 10,000 - 500 = ₹9,500 (shown in Total Balance & Profit Overview)
    await waitFor(() => {
      expect(screen.getAllByText("₹9,500").length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getAllByText("+90%")).toHaveLength(2);
    expect(screen.getByText("Dinner")).toBeInTheDocument();
    expect(screen.getByText("Want")).toBeInTheDocument();

    // Hero generated image & sidebar close/open action controls
    expect(
      screen.getByAltText(
        "Illustration of planning finances calmly with a growing money plant and savings chart"
      )
    ).toBeInTheDocument();
    const closeSidebarBtn = screen.getByRole("button", { name: "Close sidebar" });
    fireEvent.click(closeSidebarBtn);
    const openSidebarBtn = screen.getByRole("button", { name: "Open sidebar" });
    expect(openSidebarBtn).toBeInTheDocument();
    fireEvent.click(openSidebarBtn);
    expect(screen.getByRole("button", { name: "Close sidebar" })).toBeInTheDocument();

    // Top bar search navigates cleanly to /history?q=Dinner
    const searchInput = screen.getByLabelText("Search transactions");
    fireEvent.change(searchInput, { target: { value: "Dinner" } });
    fireEvent.submit(searchInput.closest("form")!);
    expect(routerPushMock).toHaveBeenCalledWith("/history?q=Dinner");

    // Notification bell opens empty state
    fireEvent.click(screen.getAllByLabelText("Notifications")[0]!);
    expect(screen.getAllByText("All caught up")[0]).toBeInTheDocument();

    // Cross-screen parity check on /today and /history for same Dexie dataset
    cleanup();
    renderWrapped(
      <TodayClient
        userId={USER_ID}
        userEmail="maya@example.com"
        initialSettings={makeSettings()}
        hasHousehold={false}
      />
    );
    await waitFor(
      () => {
        expect(screen.getAllByText("-₹500").length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 6000 }
    );

    cleanup();
    renderWrapped(
      <HistoryClient
        userId={USER_ID}
        userEmail="maya@example.com"
        initialSettings={makeSettings()}
        hasHousehold={false}
      />
    );
    // All-time unfiltered history includes prior month (+5,000) -> net ₹14,500;
    // Filtering /history to the same current-month period must match Dashboard's ₹9,500 net and ₹500 spend!
    await waitFor(
      () => {
        expect(screen.getByLabelText("Matched period totals")).toHaveTextContent(
          "₹14,500"
        );
      },
      { timeout: 6000 }
    );
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.change(screen.getByLabelText("From date"), {
      target: { value: `${THIS_MONTH}-01` },
    });
    await waitFor(() => {
      const strip = screen.getByLabelText("Matched period totals");
      expect(strip).toHaveTextContent("₹10,000");
      expect(strip).toHaveTextContent("₹500");
      expect(strip).toHaveTextContent("₹9,500");
    });
  });

  it("loads DB palette on new devices, falls back to localStorage offline, and syncs when back online", async () => {
    const db = getLocalDb();

    // 1. New device (empty localStorage) receives palette='gold' from database SSR settings
    expect(window.localStorage.getItem("mm_palette")).toBeNull();
    renderWrapped(
      <DashboardClient
        userId={USER_ID}
        userEmail="maya@example.com"
        displayName="Maya"
        hasHousehold={false}
        initialSettings={{ ...makeSettings(), palette: "gold" }}
        initialTransactions={[]}
        initialCategories={makeCategories()}
      />
    );

    await waitFor(() => {
      expect(document.documentElement.getAttribute("data-palette")).toBe("gold");
    });
    expect(window.localStorage.getItem("mm_palette")).toBe("gold");
    expect(window.localStorage.getItem("mm_palette_pending")).toBeNull();

    // 2. Offline switch in /settings queues mm_palette_pending in localStorage without network call
    cleanup();
    await db.settings.put({ ...makeSettings(), palette: "gold" });

    renderWrapped(
      <SettingsClient
        userId={USER_ID}
        userEmail="maya@example.com"
        initialSettings={{ ...makeSettings(), palette: "gold" }}
      />
    );

    fireEvent.click(screen.getByTestId("settings-hub-appearance"));
    fireEvent.click(screen.getByRole("button", { name: /Green/i }));
    await waitFor(() => {
      expect(document.documentElement.getAttribute("data-palette")).toBe("green");
    });
    expect(window.localStorage.getItem("mm_palette")).toBe("green");
    expect(window.localStorage.getItem("mm_palette_pending")).toBe("green");

    // 3. Reconnecting online flushes pending palette via PATCH /api/settings and clears pending flag
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/settings")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              settings: { ...makeSettings(), palette: "green" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            settings: { ...makeSettings(), palette: "green" },
            categories: [],
            shortcuts: [],
            transactions: [],
            dailyLogs: [],
            recurringRules: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    window.dispatchEvent(new Event("online"));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).includes("/api/settings") &&
            (init as RequestInit)?.method === "PATCH" &&
            String((init as RequestInit)?.body).includes('"palette":"green"')
        )
      ).toBe(true);
    });
    await waitFor(() => {
      expect(window.localStorage.getItem("mm_palette_pending")).toBeNull();
    });

    // 4. Switching to Gold while online and saving form includes palette in PATCH /api/settings
    fireEvent.click(screen.getByRole("button", { name: /Gold/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).includes("/api/settings") &&
            (init as RequestInit)?.method === "PATCH" &&
            String((init as RequestInit)?.body).includes('"palette":"gold"')
        )
      ).toBe(true);
    });
  });

  it("navigates Settings Hub -> sub-pages with live previews, Floating Unsaved Pill Bar Discard/Review/Save, and zero raw keys across en/ta/hi", async () => {
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/settings")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              settings: { ...makeSettings(), text_size: "large", ui_style: "crisp" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            settings: makeSettings(),
            categories: [],
            shortcuts: [],
            transactions: [],
            dailyLogs: [],
            recurringRules: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1. Renders Settings Hub cleanly in en, ta, hi with zero raw keys
    for (const loc of ["en", "ta", "hi"] as const) {
      const view = render(
        <ThemeProvider>
          <I18nProvider initialLocale={loc}>
            <SettingsClient
              userId={USER_ID}
              userEmail="maya@example.com"
              initialSettings={makeSettings()}
            />
          </I18nProvider>
        </ThemeProvider>
      );
      expect(screen.getByTestId("settings-hub-appearance")).toBeInTheDocument();
      expect(screen.getByTestId("settings-hub-language")).toBeInTheDocument();
      expect(screen.getByTestId("settings-hub-notifications")).toBeInTheDocument();
      expect(screen.getByTestId("settings-hub-privacy")).toBeInTheDocument();
      expect(screen.getByTestId("settings-hub-review")).toBeInTheDocument();
      expect(view.container.textContent).not.toMatch(/\bsettings\.hub\./);
      view.unmount();
    }

    // 2. Appearance sub-page live preview + 4-step text size + 3 UI styles + Floating Bar Discard
    renderWrapped(
      <SettingsClient
        userId={USER_ID}
        userEmail="maya@example.com"
        initialSettings={makeSettings()}
      />
    );
    expect(screen.queryByTestId("settings-floating-save-bar")).toBeNull();

    fireEvent.click(screen.getByTestId("settings-hub-appearance"));
    expect(screen.getByTestId("settings-preview-appearance")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("settings-text-size-small"));
    fireEvent.click(screen.getByTestId("settings-ui-style-crisp"));
    expect(screen.getByTestId("settings-floating-save-bar")).toHaveTextContent(
      "2 changes"
    );

    // Discard reverts everything and removes floating bar
    fireEvent.click(screen.getByTestId("settings-floating-discard"));
    expect(screen.queryByTestId("settings-floating-save-bar")).toBeNull();

    // 3. Language sub-page live greeting preview updates immediately
    fireEvent.click(screen.getByTestId("settings-subpage-back"));
    fireEvent.click(screen.getByTestId("settings-hub-language"));
    expect(screen.getByTestId("settings-preview-language")).toHaveTextContent("Hello");
    fireEvent.click(screen.getByTestId("settings-lang-ta"));
    expect(screen.getByTestId("settings-preview-language")).toHaveTextContent("வணக்கம்");

    // 4. Notifications live banner reacts to chime/buzz toggles, Review shows summary, Save persists
    fireEvent.click(screen.getByTestId("settings-subpage-back"));
    fireEvent.click(screen.getByTestId("settings-hub-notifications"));
    const notifPreview = screen.getByTestId("settings-preview-notifications");
    expect(notifPreview).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-notify-chime-toggle"));
    fireEvent.click(screen.getByTestId("settings-notify-buzz-toggle"));
    expect(screen.getByTestId("settings-floating-save-bar")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("settings-floating-review"));
    expect(screen.getByTestId("settings-preview-review")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-floating-save"));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).includes("/api/settings") &&
            (init as RequestInit)?.method === "PATCH" &&
            String((init as RequestInit)?.body).includes('"language":"ta"')
        )
      ).toBe(true);
    });
  });
});
