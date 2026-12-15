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
import { AppLockGate } from "@/components/security/app-lock-gate";
import { AppLockProvider } from "@/components/security/app-lock-context";
import { SecurityClient } from "@/components/security/security-client";
import { SecuritySection } from "@/components/security/security-section";
import { HouseholdClient } from "@/components/household/household-client";
import { HouseholdSection } from "@/components/household/household-section";
import { MemberFilterBar } from "@/components/household/member-filter-bar";
import { SettingsClient } from "@/components/settings/settings-client";
import { TransactionItemRow } from "@/components/transactions/transaction-item-row";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { TodayClient } from "@/components/transactions/today-client";
import { HistoryClient } from "@/components/transactions/history-client";
import { AnalyticsClient } from "@/components/analytics/analytics-client";
import { BudgetClient } from "@/components/decisions/budget-client";
import { GoalsClient } from "@/components/decisions/goals-client";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import type {
  BudgetRecord,
  Phase4WorkspaceBundle,
  SavingsGoalRecord,
} from "@/lib/decisions/types";
import type { HouseholdBundle, HouseholdMemberSummary } from "@/lib/household/context";
import type { LocalCategory, LocalSettings, LocalTransaction } from "@/lib/offline/db";

const routerPushMock = vi.fn();
const routerReplaceMock = vi.fn();
const routerRefreshMock = vi.fn();
let currentMockPathname = "/settings";

vi.mock("next/navigation", () => ({
  usePathname: () => currentMockPathname,
  useRouter: () => ({
    push: routerPushMock,
    replace: routerReplaceMock,
    refresh: routerRefreshMock,
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const RAW_KEY_RE = new RegExp(
  `\\b(${Object.keys(enMessages).join("|")})\\.[a-z0-9][a-zA-Z0-9_.]+\\b`
);

const USER_ME = "11111111-1111-4111-8111-111111111111";
const USER_PARTNER = "22222222-2222-4222-8222-222222222222";
const HOUSEHOLD_ID = "99999999-9999-4999-8999-999999999999";
const TODAY = getLocalDateKeyInTimezone(new Date(), "Asia/Kolkata");

const HOUSEHOLD_MEMBERS: HouseholdMemberSummary[] = [
  {
    id: "mem-1",
    household_id: HOUSEHOLD_ID,
    user_id: USER_ME,
    role: "owner",
    joined_at: "2026-12-01T00:00:00Z",
    display_name: "Arun",
    email: "arun@example.com",
  },
  {
    id: "mem-2",
    household_id: HOUSEHOLD_ID,
    user_id: USER_PARTNER,
    role: "member",
    joined_at: "2026-12-02T00:00:00Z",
    display_name: "Priya",
    email: "priya@example.com",
  },
];

const SETTINGS: LocalSettings = {
  user_id: USER_ME,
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
  active_household_id: HOUSEHOLD_ID,
  weekly_backup_enabled: false,
  last_weekly_backup_at: null,
  app_lock_enabled: false,
  app_lock_pin_set: false,
  app_lock_timeout_seconds: 300,
  app_lock_biometric_enabled: false,
  updated_at: "2026-12-01T00:00:00Z",
};

const CATEGORIES: LocalCategory[] = [
  {
    id: "cat-food",
    user_id: USER_ME,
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
    user_id: USER_ME,
    household_id: null,
    system_key: "salary_income",
    name: "Salary/Income",
    is_custom_name: false,
    icon: "wallet",
    type: "income",
    is_hidden: false,
    sort_order: 2,
    updated_at: "2026-12-01T00:00:00Z",
  },
];

const VISIBLE_TRANSACTIONS: LocalTransaction[] = [
  {
    id: "tx-me-shared-exp",
    user_id: USER_ME,
    household_id: HOUSEHOLD_ID,
    category_id: "cat-food",
    type: "expense",
    amount: "300.00",
    currency: "INR",
    item: "Shared Groceries",
    note: null,
    tx_date: TODAY,
    tx_at: `${TODAY}T08:00:00.000Z`,
    need_want: "need",
    is_private: false,
    source: "manual",
    client_tx_id: "c-me-1",
    recurring_rule_id: null,
    created_at: `${TODAY}T08:00:00.000Z`,
    updated_at: `${TODAY}T08:00:00.000Z`,
    deleted_at: null,
  },
  {
    id: "tx-me-private-inc",
    user_id: USER_ME,
    household_id: HOUSEHOLD_ID,
    category_id: "cat-salary",
    type: "income",
    amount: "1000.00",
    currency: "INR",
    item: "Private Bonus",
    note: null,
    tx_date: TODAY,
    tx_at: `${TODAY}T09:00:00.000Z`,
    need_want: null,
    is_private: true,
    source: "manual",
    client_tx_id: "c-me-2",
    recurring_rule_id: null,
    created_at: `${TODAY}T09:00:00.000Z`,
    updated_at: `${TODAY}T09:00:00.000Z`,
    deleted_at: null,
  },
  {
    id: "tx-partner-shared-exp",
    user_id: USER_PARTNER,
    household_id: HOUSEHOLD_ID,
    category_id: "cat-food",
    type: "expense",
    amount: "200.00",
    currency: "INR",
    item: "Partner Snacks",
    note: null,
    tx_date: TODAY,
    tx_at: `${TODAY}T10:00:00.000Z`,
    need_want: "want",
    is_private: false,
    source: "manual",
    client_tx_id: "c-pt-1",
    recurring_rule_id: null,
    created_at: `${TODAY}T10:00:00.000Z`,
    updated_at: `${TODAY}T10:00:00.000Z`,
    deleted_at: null,
  },
];

const HOUSEHOLD_BUNDLE: HouseholdBundle = {
  household: {
    id: HOUSEHOLD_ID,
    name: "Arun & Priya Home",
    currency: "INR",
    owner_user_id: USER_ME,
    my_role: "owner",
  },
  members: HOUSEHOLD_MEMBERS,
  sentInvitations: [
    {
      id: "inv-1",
      household_id: HOUSEHOLD_ID,
      household_name: "Arun & Priya Home",
      invited_email: "brother@example.com",
      role: "member",
      status: "pending",
      expires_at: "2026-12-14T00:00:00Z",
      created_at: "2026-12-07T00:00:00Z",
    },
  ],
  receivedInvitations: [],
  activityLog: [
    {
      id: "act-1",
      household_id: HOUSEHOLD_ID,
      actor_user_id: USER_ME,
      actor_name: "Arun",
      entity_type: "transaction",
      entity_id: "tx-me-shared-exp",
      action: "added",
      summary: "Shared Groceries · 300.00",
      created_at: `${TODAY}T08:00:00Z`,
    },
    {
      id: "act-2",
      household_id: HOUSEHOLD_ID,
      actor_user_id: USER_PARTNER,
      actor_name: "Priya",
      entity_type: "transaction",
      entity_id: "tx-partner-shared-exp",
      action: "added",
      summary: "Partner Snacks · 200.00",
      created_at: `${TODAY}T10:00:00Z`,
    },
  ],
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
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: true,
  });

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.startsWith("/api/bootstrap")) {
        return new Response(
          JSON.stringify({
            userId: USER_ME,
            email: "arun@example.com",
            settings: SETTINGS,
            categories: CATEGORIES,
            shortcuts: [],
            transactions: VISIBLE_TRANSACTIONS,
            dailyLogs: [],
            recurringRules: [],
            summaries: null,
            budgets: [],
            goals: [],
            plannedExpenses: [],
            loans: [],
            billsDues: [],
            household: HOUSEHOLD_BUNDLE.household,
            householdMembers: HOUSEHOLD_MEMBERS,
          }),
          { status: 200 }
        );
      }

      if (url.startsWith("/api/transactions")) {
        const sp = new URL(url, "http://localhost").searchParams;
        const mId = sp.get("memberId");
        const filtered = VISIBLE_TRANSACTIONS.filter((t) => {
          if (!mId || mId === "all") return true;
          if (mId === "me") return t.user_id === USER_ME;
          return t.user_id === mId && !t.is_private;
        });
        let inc = 0;
        let exp = 0;
        for (const t of filtered) {
          if (t.type === "income") inc += Number(t.amount);
          else if (t.type === "expense") exp += Number(t.amount);
        }
        return new Response(
          JSON.stringify({
            transactions: filtered,
            hasMore: false,
            summary: {
              income: inc.toFixed(2),
              expense: exp.toFixed(2),
              net: (inc - exp).toFixed(2),
              count: filtered.length,
            },
          }),
          { status: 200 }
        );
      }

      if (url.startsWith("/api/analytics")) {
        const sp = new URL(url, "http://localhost").searchParams;
        const mId = sp.get("memberId");
        const filtered = VISIBLE_TRANSACTIONS.filter((t) => {
          if (!mId || mId === "all") return true;
          if (mId === "me") return t.user_id === USER_ME;
          return t.user_id === mId && !t.is_private;
        });
        let inc = 0;
        let exp = 0;
        let needs = 0;
        let wants = 0;
        let untagged = 0;
        for (const t of filtered) {
          const amt = Number(t.amount);
          if (t.type === "income") inc += amt;
          else if (t.type === "expense") {
            exp += amt;
            if (t.need_want === "need") needs += amt;
            else if (t.need_want === "want") wants += amt;
            else untagged += amt;
          }
        }
        return new Response(
          JSON.stringify({
            mode: sp.get("mode") ?? "month",
            anchorDate: sp.get("anchor") ?? TODAY,
            summary: {
              totalIn: inc.toFixed(2),
              totalOut: exp.toFixed(2),
              balance: (inc - exp).toFixed(2),
              count: filtered.length,
              needsTotal: needs.toFixed(2),
              wantsTotal: wants.toFixed(2),
              untaggedSpend: untagged.toFixed(2),
              categoryTotals: [],
            },
            prevSummary: {
              totalIn: "0.00",
              totalOut: "0.00",
              balance: "0.00",
              count: 0,
              needsTotal: "0.00",
              wantsTotal: "0.00",
              untaggedSpend: "0.00",
              categoryTotals: [],
            },
            dailyRows: [],
            monthlyRows: [],
            periodTransactions: filtered,
          }),
          { status: 200 }
        );
      }

      if (url === "/api/security/status") {
        return new Response(
          JSON.stringify({
            appLockEnabled: true,
            pinSet: true,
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

      if (url === "/api/security/pin/verify") {
        const body = JSON.parse((init?.body as string) || "{}") as { pin?: string };
        if (body.pin === "2580") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: "Incorrect PIN" }), {
          status: 401,
        });
      }

      if (url === "/api/backup/cloud") {
        return new Response(JSON.stringify({ backups: [] }), { status: 200 });
      }

      if (url === "/api/household") {
        return new Response(JSON.stringify(HOUSEHOLD_BUNDLE), { status: 200 });
      }

      if (url === "/api/privacy/delete-all") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }

      if (
        url === "/api/notifications" ||
        url === "/api/budgets" ||
        url === "/api/goals"
      ) {
        return new Response(
          JSON.stringify({ unreadCount: 0, budgets: [], goals: [] }),
          {
            status: 200,
          }
        );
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

describe("Phase 6 UI — App Lock Gate (Direct URL protection, PIN Unlock & Forgot PIN)", () => {
  it("blocks direct-URL children while locked, rejects bad PIN, unlocks on valid PIN, and exposes Forgot PIN email reset", async () => {
    renderWithProviders(
      <AppLockGate
        isAuthenticated
        initialLocked
        appLockEnabled
        biometricEnabled={false}
        timeoutSeconds={300}
        userEmail="arun@example.com"
      >
        <div data-testid="protected-app-body">Sensitive Budget & Balances</div>
      </AppLockGate>
    );

    // Direct URL render while locked must NEVER render protected children
    expect(screen.getByTestId("app-lock-screen")).toBeInTheDocument();
    expect(screen.queryByTestId("protected-app-body")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /protects the app screen only — it does not encrypt your device storage/i
      )
    ).toBeInTheDocument();

    // Forgot PIN shows re-verify email confirmation path
    fireEvent.click(screen.getByRole("button", { name: "Forgot PIN?" }));
    expect(
      screen.getByRole("button", { name: /Sign in with email to reset PIN/i })
    ).toBeInTheDocument();

    // Wrong PIN stays locked
    const input = screen.getByLabelText("Enter PIN");
    fireEvent.change(input, { target: { value: "9999" } });
    fireEvent.submit(input.closest("form")!);
    await expect(screen.findByRole("alert")).resolves.toHaveTextContent(
      /Incorrect PIN/i
    );
    expect(screen.queryByTestId("protected-app-body")).not.toBeInTheDocument();

    // Correct PIN unlocks and mounts children
    fireEvent.change(input, { target: { value: "2580" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => {
      expect(screen.getByTestId("protected-app-body")).toBeInTheDocument();
    });
  });
});

describe("Phase 6 UI — Security, Backups & Typed DELETE Confirmation", () => {
  it("renders timeout choices, JSON/Excel backups, enforces typed DELETE confirmation, and translates cleanly", async () => {
    const fakeWorkspace = {
      transactions: VISIBLE_TRANSACTIONS,
      categories: CATEGORIES,
      shortcuts: [],
      goals: [],
      budgets: [],
      settings: SETTINGS,
      reload: vi.fn().mockResolvedValue(undefined),
    } as unknown as Parameters<typeof SecuritySection>[0]["workspace"];

    const { container } = renderWithProviders(
      <SecuritySection
        userId={USER_ME}
        userEmail="arun@example.com"
        workspace={fakeWorkspace}
      />
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Auto-lock after inactivity")).toBeInTheDocument();
    });

    const timeoutSelect = screen.getByLabelText(
      "Auto-lock after inactivity"
    ) as HTMLSelectElement;
    expect(Array.from(timeoutSelect.options).map((o) => o.value)).toEqual([
      "0",
      "60",
      "300",
      "900",
      "1800",
    ]);

    expect(
      screen.getByRole("link", { name: /Download JSON Backup/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Download Excel/i })).toBeInTheDocument();
    expect(
      screen.getByText(/No developer, support staff, or super-admin account/i)
    ).toBeInTheDocument();

    // Typed DELETE guard rejects lowercase or empty before calling API
    const deleteInput = screen.getByLabelText(/Type DELETE/i);
    fireEvent.change(deleteInput, { target: { value: "delete" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete all my data" }));
    expect(
      await screen.findByText(/Please type DELETE in capital letters/i)
    ).toBeInTheDocument();

    const fetchMock = vi.mocked(globalThis.fetch);
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/privacy/delete-all",
      expect.anything()
    );

    fireEvent.change(deleteInput, { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete all my data" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/privacy/delete-all",
        expect.objectContaining({ method: "POST" })
      );
    });

    expect(container.textContent).not.toMatch(RAW_KEY_RE);
  });
});

describe("Phase 6 UI — Household Mode, Author-Only Edits & 4-Screen Member Parity", () => {
  it("renders Household members, shared-only activity log, owner controls, and author-only row actions", async () => {
    const fakeWorkspace = {
      reload: vi.fn().mockResolvedValue(undefined),
    } as unknown as Parameters<typeof HouseholdSection>[0]["workspace"];

    const { container } = renderWithProviders(
      <HouseholdSection userId={USER_ME} workspace={fakeWorkspace} currency="INR" />
    );

    await waitFor(() => {
      expect(screen.getByText("Arun & Priya Home")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Logs shared \(non-private\) entries only/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Shared Groceries · 300.00/i)).toBeInTheDocument();
    expect(screen.getByText(/brother@example\.com/)).toBeInTheDocument();
    expect(screen.getByText(/Expires 2026-12-14/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(RAW_KEY_RE);

    cleanup();

    // Non-author co-member row MUST hide Edit and Delete buttons while showing author badge
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onDuplicate = vi.fn();
    const { container: rowContainer } = renderWithProviders(
      <ul>
        <TransactionItemRow
          transaction={VISIBLE_TRANSACTIONS[0]!}
          category={CATEGORIES[0]}
          locale="en"
          currency="INR"
          numberFormat="indian"
          currentUserId={USER_ME}
          authorLabel="Arun"
          onEdit={onEdit}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
        />
        <TransactionItemRow
          transaction={VISIBLE_TRANSACTIONS[2]!}
          category={CATEGORIES[0]}
          locale="en"
          currency="INR"
          numberFormat="indian"
          currentUserId={USER_ME}
          authorLabel="Priya"
          onEdit={onEdit}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
        />
      </ul>
    );

    const rows = within(rowContainer).getAllByRole("listitem");
    expect(
      within(rows[0]!).getByRole("button", { name: /^Edit/i })
    ).toBeInTheDocument();
    expect(
      within(rows[0]!).getByRole("button", { name: /^Delete/i })
    ).toBeInTheDocument();
    expect(within(rows[1]!).queryByRole("button", { name: /^Edit/i })).toBeNull();
    expect(within(rows[1]!).queryByRole("button", { name: /^Delete/i })).toBeNull();
    expect(within(rows[1]!).getByText("Priya")).toBeInTheDocument();
  });

  it("keeps equal totals across /, /today, /history, and /analytics for All, Me, and Partner filters", async () => {
    const emptyDecisions: Phase4WorkspaceBundle = {
      budgets: [],
      goals: [],
      plannedExpenses: [],
      loans: [],
      billsDues: [],
    };

    // 1. Dashboard (/)
    const dash = renderWithProviders(
      <DashboardClient
        userId={USER_ME}
        userEmail="arun@example.com"
        displayName="Arun"
        hasHousehold
        initialSettings={SETTINGS}
        initialTransactions={VISIBLE_TRANSACTIONS}
        initialCategories={CATEGORIES}
        initialDecisions={emptyDecisions}
      />
    );
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: "Priya" })).toBeInTheDocument();
      },
      { timeout: 12000 }
    );
    // Net for All = 1000 - (300 + 200) = ₹500
    expect(dash.container.textContent).toContain("₹500");

    fireEvent.click(screen.getByRole("button", { name: "Priya" }));
    await waitFor(
      () => {
        expect(dash.container.textContent).toContain("-₹200");
      },
      { timeout: 12000 }
    );
    dash.unmount();

    // 2. /today
    const todayView = renderWithProviders(
      <TodayClient
        userId={USER_ME}
        userEmail="arun@example.com"
        displayName="Arun"
        initialSettings={SETTINGS}
        hasHousehold
      />
    );
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: "Priya" })).toBeInTheDocument();
      },
      { timeout: 12000 }
    );
    expect(todayView.container.textContent).toContain("₹500");
    fireEvent.click(screen.getByRole("button", { name: "Priya" }));
    await waitFor(
      () => {
        expect(todayView.container.textContent).toContain("-₹200");
      },
      { timeout: 12000 }
    );
    todayView.unmount();

    // 3. /history
    const historyView = renderWithProviders(
      <HistoryClient
        userId={USER_ME}
        userEmail="arun@example.com"
        displayName="Arun"
        initialSettings={SETTINGS}
        hasHousehold
      />
    );
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: "Priya" })).toBeInTheDocument();
      },
      { timeout: 12000 }
    );
    await waitFor(
      () => {
        expect(historyView.container.textContent).toContain("₹500");
      },
      { timeout: 12000 }
    );
    fireEvent.click(screen.getByRole("button", { name: "Priya" }));
    await waitFor(
      () => {
        expect(historyView.container.textContent).toContain("-₹200");
      },
      { timeout: 12000 }
    );
    historyView.unmount();

    // 4. /analytics
    const analyticsView = renderWithProviders(
      <AnalyticsClient
        userId={USER_ME}
        userEmail="arun@example.com"
        displayName="Arun"
        hasHousehold
        initialSettings={SETTINGS}
        initialTransactions={VISIBLE_TRANSACTIONS}
        initialCategories={CATEGORIES}
        initialTodayDate={TODAY}
      />
    );
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: "Priya" })).toBeInTheDocument();
      },
      { timeout: 12000 }
    );
    await waitFor(
      () => {
        expect(screen.getByTestId("analytics-kpi-strip").textContent).toContain("₹500");
      },
      { timeout: 12000 }
    );
    fireEvent.click(screen.getByRole("button", { name: "Priya" }));
    await waitFor(
      () => {
        expect(screen.getByTestId("analytics-kpi-strip").textContent).toContain(
          "-₹200"
        );
      },
      { timeout: 12000 }
    );
    analyticsView.unmount();
  });

  it("shows shared-with-household option and owner-only delete buttons on Budgets and Goals", async () => {
    const partnerBudget: BudgetRecord = {
      id: "b-partner",
      user_id: USER_PARTNER,
      household_id: HOUSEHOLD_ID,
      category_id: null,
      amount: "5000.00",
      period: "monthly",
      alert_80_enabled: true,
      alert_100_enabled: true,
      is_private: false,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };
    const partnerGoal: SavingsGoalRecord = {
      id: "g-partner",
      user_id: USER_PARTNER,
      household_id: HOUSEHOLD_ID,
      name: "Partner Bike Fund",
      goal_type: "savings",
      target_amount: "20000.00",
      current_amount: "2000.00",
      target_date: null,
      leftover_split_pct: 0,
      is_private: false,
      is_archived: false,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const budgetRender = renderWithProviders(
      <BudgetClient
        userId={USER_ME}
        userEmail="arun@example.com"
        initialSettings={SETTINGS}
        initialTransactions={VISIBLE_TRANSACTIONS}
        initialCategories={CATEGORIES}
        initialDecisions={{
          budgets: [partnerBudget],
          goals: [],
          plannedExpenses: [],
          loans: [],
          billsDues: [],
        }}
        initialTodayDate={TODAY}
      />
    );
    expect(screen.getByLabelText("Share with household")).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByText("Household")).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).queryByRole("button", { name: /Delete/i })
    ).toBeNull();
    budgetRender.unmount();

    const goalsRender = renderWithProviders(
      <GoalsClient
        userId={USER_ME}
        userEmail="arun@example.com"
        initialSettings={SETTINGS}
        initialTransactions={VISIBLE_TRANSACTIONS}
        initialDecisions={{
          budgets: [],
          goals: [partnerGoal],
          plannedExpenses: [],
          loans: [],
          billsDues: [],
        }}
        initialTodayDate={TODAY}
      />
    );
    expect(screen.getByLabelText("Share with household")).toBeInTheDocument();
    expect(screen.getAllByText("Partner Bike Fund").length).toBeGreaterThanOrEqual(1);
    expect(
      screen.queryByRole("button", { name: /Delete Partner Bike Fund/i })
    ).toBeNull();
    goalsRender.unmount();
  });

  it("renders MemberFilterBar without raw keys in Tamil locale", () => {
    const onChange = vi.fn();
    const { container } = renderWithProviders(
      <MemberFilterBar
        members={HOUSEHOLD_MEMBERS}
        currentUserId={USER_ME}
        value="all"
        onChange={onChange}
      />,
      "ta"
    );
    expect(screen.getByRole("button", { name: "அனைவரும்" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "நான்" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(RAW_KEY_RE);
  });

  it("moves Security & Household out of Settings into dedicated pages, keeps compact Settings card, redirects legacy hashes, and checks App Lock + nav links", async () => {
    currentMockPathname = "/settings";
    window.history.replaceState(null, "", "/settings");
    const settingsView = renderWithProviders(
      <SettingsClient
        userId={USER_ME}
        userEmail="arun@example.com"
        initialSettings={SETTINGS}
      />
    );

    const linksCard = screen.getByTestId("settings-more-pages-card");
    expect(within(linksCard).getByRole("link", { name: "Security" })).toHaveAttribute(
      "href",
      "/security"
    );
    expect(within(linksCard).getByRole("link", { name: "Household" })).toHaveAttribute(
      "href",
      "/household"
    );
    expect(screen.queryByRole("heading", { name: "App Lock" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Household Sharing" })).toBeNull();

    // Sidebar and mobile navigation include /security and /household instead of #anchors
    expect(document.querySelector("aside a[href='/security']")).toBeInTheDocument();
    expect(document.querySelector("aside a[href='/household']")).toBeInTheDocument();
    expect(document.querySelector("a[href='/settings#security']")).toBeNull();
    expect(document.querySelector("a[href='/settings#household']")).toBeNull();
    settingsView.unmount();

    // Backward-compatible hash redirects
    window.history.replaceState(null, "", "/settings?reset_pin=1#security");
    const secRedirectRender = renderWithProviders(
      <SettingsClient
        userId={USER_ME}
        userEmail="arun@example.com"
        initialSettings={SETTINGS}
      />
    );
    await waitFor(() => {
      expect(routerReplaceMock).toHaveBeenCalledWith("/security?reset_pin=1");
    });
    secRedirectRender.unmount();

    window.history.replaceState(null, "", "/settings?invite=inv-1#household");
    const hhRedirectRender = renderWithProviders(
      <SettingsClient
        userId={USER_ME}
        userEmail="arun@example.com"
        initialSettings={SETTINGS}
      />
    );
    await waitFor(() => {
      expect(routerReplaceMock).toHaveBeenCalledWith("/household?invite=inv-1");
    });
    hhRedirectRender.unmount();
    window.history.replaceState(null, "", "/");

    // Dedicated /security & /household pages render cleanly across en, ta, hi with localized titles
    currentMockPathname = "/security";
    for (const loc of ["en", "ta", "hi"] as const) {
      const secPage = renderWithProviders(
        <SecurityClient
          userId={USER_ME}
          userEmail="arun@example.com"
          initialSettings={{ ...SETTINGS, language: loc }}
        />,
        loc
      );
      expect(screen.getByTestId("security-page-root")).toBeInTheDocument();
      expect(secPage.container.textContent).not.toMatch(RAW_KEY_RE);
      expect(document.title).not.toMatch(RAW_KEY_RE);
      secPage.unmount();
    }

    currentMockPathname = "/household";
    for (const loc of ["en", "ta", "hi"] as const) {
      const hhPage = renderWithProviders(
        <HouseholdClient
          userId={USER_ME}
          userEmail="arun@example.com"
          initialSettings={{ ...SETTINGS, language: loc }}
          initialCategories={CATEGORIES}
        />,
        loc
      );
      expect(screen.getByTestId("household-page-root")).toBeInTheDocument();
      expect(hhPage.container.textContent).not.toMatch(RAW_KEY_RE);
      expect(document.title).not.toMatch(RAW_KEY_RE);
      hhPage.unmount();
    }

    // App Lock gate protects /security and /household when initialLocked is true
    currentMockPathname = "/security";
    const lockedSecurity = renderWithProviders(
      <AppLockProvider
        value={{
          initialLocked: true,
          appLockEnabled: true,
          biometricEnabled: false,
          timeoutSeconds: 300,
          canResetViaReauth: false,
        }}
      >
        <SecurityClient
          userId={USER_ME}
          userEmail="arun@example.com"
          initialSettings={{ ...SETTINGS, app_lock_enabled: true }}
        />
      </AppLockProvider>
    );
    expect(screen.getByTestId("app-lock-screen")).toBeInTheDocument();
    expect(screen.queryByTestId("security-page-root")).toBeNull();
    lockedSecurity.unmount();

    currentMockPathname = "/household";
    const lockedHousehold = renderWithProviders(
      <AppLockProvider
        value={{
          initialLocked: true,
          appLockEnabled: true,
          biometricEnabled: false,
          timeoutSeconds: 300,
          canResetViaReauth: false,
        }}
      >
        <HouseholdClient
          userId={USER_ME}
          userEmail="arun@example.com"
          initialSettings={{ ...SETTINGS, app_lock_enabled: true }}
          initialCategories={CATEGORIES}
        />
      </AppLockProvider>
    );
    expect(screen.getByTestId("app-lock-screen")).toBeInTheDocument();
    expect(screen.queryByTestId("household-page-root")).toBeNull();
    lockedHousehold.unmount();

    currentMockPathname = "/settings";
  });
});
