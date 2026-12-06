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
import { SyncProvider } from "@/components/providers/sync-provider";
import { QuickAddForm } from "@/components/transactions/quick-add-form";
import { QuickAddSheet } from "@/components/transactions/quick-add-sheet";
import { FloatingAddButton } from "@/components/transactions/floating-add-button";
import {
  getLocalDb,
  type LocalCategory,
  type LocalSettings,
  type LocalShortcut,
  type LocalTransaction,
} from "@/lib/offline/db";
import type { AppLocale } from "@/config/app";

const TEST_USER_ID = "user-quick-add-test-1";
const NOW_ISO = "2026-04-04T08:00:00.000Z";

function createSettings(locale: AppLocale = "en"): LocalSettings {
  return {
    user_id: TEST_USER_ID,
    language: locale,
    currency: "INR",
    number_format: "auto",
    timezone: "Asia/Kolkata",
    reminder_time: "18:00",
    reminder_enabled: false,
    weekly_summary_enabled: false,
    week_start_day: "monday",
    theme: "dark",
    text_size: "normal",
    monthly_income: null,
    monthly_savings_goal: null,
    onboarding_completed: true,
    active_household_id: null,
    updated_at: NOW_ISO,
  };
}

function createSampleCategories(): LocalCategory[] {
  return [
    {
      id: "cat-food",
      user_id: TEST_USER_ID,
      household_id: null,
      system_key: "food",
      name: "Food",
      is_custom_name: false,
      icon: "utensils",
      type: "expense",
      is_hidden: false,
      sort_order: 1,
      updated_at: NOW_ISO,
    },
    {
      id: "cat-snacks",
      user_id: TEST_USER_ID,
      household_id: null,
      system_key: "snacks",
      name: "Snacks",
      is_custom_name: false,
      icon: "coffee",
      type: "expense",
      is_hidden: false,
      sort_order: 2,
      updated_at: NOW_ISO,
    },
    {
      id: "cat-transport",
      user_id: TEST_USER_ID,
      household_id: null,
      system_key: "transport_fuel",
      name: "Transport/Fuel",
      is_custom_name: false,
      icon: "car",
      type: "expense",
      is_hidden: false,
      sort_order: 3,
      updated_at: NOW_ISO,
    },
    {
      id: "cat-groceries",
      user_id: TEST_USER_ID,
      household_id: null,
      system_key: "groceries",
      name: "Groceries",
      is_custom_name: false,
      icon: "shopping-basket",
      type: "expense",
      is_hidden: false,
      sort_order: 4,
      updated_at: NOW_ISO,
    },
    {
      id: "cat-bills",
      user_id: TEST_USER_ID,
      household_id: null,
      system_key: "bills",
      name: "Bills",
      is_custom_name: false,
      icon: "receipt",
      type: "expense",
      is_hidden: false,
      sort_order: 5,
      updated_at: NOW_ISO,
    },
    {
      id: "cat-health",
      user_id: TEST_USER_ID,
      household_id: null,
      system_key: "health",
      name: "Health",
      is_custom_name: false,
      icon: "heart-pulse",
      type: "expense",
      is_hidden: false,
      sort_order: 6,
      updated_at: NOW_ISO,
    },
    {
      id: "cat-education",
      user_id: TEST_USER_ID,
      household_id: null,
      system_key: "education",
      name: "Education",
      is_custom_name: false,
      icon: "graduation-cap",
      type: "expense",
      is_hidden: false,
      sort_order: 7,
      updated_at: NOW_ISO,
    },
    {
      id: "cat-salary",
      user_id: TEST_USER_ID,
      household_id: null,
      system_key: "salary_income",
      name: "Salary/Income",
      is_custom_name: false,
      icon: "wallet",
      type: "income",
      is_hidden: false,
      sort_order: 8,
      updated_at: NOW_ISO,
    },
  ];
}

function setOnlineStatus(online: boolean) {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

function renderWithProviders(ui: React.ReactElement, locale: AppLocale = "en") {
  return render(
    <ThemeProvider initialTheme="dark" initialTextSize="normal">
      <I18nProvider initialLocale={locale}>
        <SyncProvider userId={TEST_USER_ID}>{ui}</SyncProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}

beforeEach(async () => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  setOnlineStatus(false);

  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("dark"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });

  Object.defineProperty(window.navigator, "vibrate", {
    configurable: true,
    value: vi.fn(() => true),
  });

  const db = getLocalDb();
  await db.transactions.clear();
  await db.outbox.clear();
  await db.shortcuts.clear();
  await db.categories.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("QuickAddForm & Add-as-Sheet UI", () => {
  it("parses English and Tamil Smart Bar inputs live without auto-saving and highlights unclear fields", async () => {
    const onTransactionSaved = vi.fn();
    renderWithProviders(
      <QuickAddForm
        mode="page"
        userId={TEST_USER_ID}
        settings={createSettings("en")}
        categories={createSampleCategories()}
        shortcuts={[]}
        transactions={[]}
        hasHousehold={false}
        onTransactionSaved={onTransactionSaved}
        onTransactionRemoved={vi.fn()}
        onShortcutCreated={vi.fn()}
        onShortcutDeleted={vi.fn()}
      />,
      "en"
    );

    const smartInput = screen.getByLabelText("Smart entry");
    expect(
      screen.getByText("Your shortcuts and frequent items will appear here.")
    ).toBeInTheDocument();

    fireEvent.change(smartInput, { target: { value: "petrol 600 yesterday" } });

    expect(screen.getByText("Looks right?")).toBeInTheDocument();
    expect(screen.getByLabelText("Amount")).toHaveValue("600");
    expect(screen.getByRole("button", { name: "Transport/Fuel" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: "Yesterday" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: /Save ₹600/ })).toBeEnabled();
    expect(onTransactionSaved).not.toHaveBeenCalled();

    // Unclear input shows hint and highlights missing fields without guessing
    fireEvent.change(smartInput, { target: { value: "bought something" } });
    expect(screen.getByText("Check highlighted field")).toBeInTheDocument();
    expect(screen.getByLabelText("Amount")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    // Tamil phrase parsing
    fireEvent.change(smartInput, { target: { value: "காபி 30 இன்று" } });
    expect(screen.getByLabelText("Amount")).toHaveValue("30");
    expect(screen.getByRole("button", { name: "Snacks" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(onTransactionSaved).not.toHaveBeenCalled();
  });

  it("supports native decimal keyboard, quick chips, disabled reasons, More category modal, offline save, and Undo", async () => {
    const onTransactionSaved = vi.fn();
    const onTransactionRemoved = vi.fn();
    const categories = createSampleCategories();

    renderWithProviders(
      <QuickAddForm
        mode="page"
        userId={TEST_USER_ID}
        settings={createSettings("en")}
        categories={categories}
        shortcuts={[]}
        transactions={[]}
        hasHousehold={false}
        onTransactionSaved={onTransactionSaved}
        onTransactionRemoved={onTransactionRemoved}
        onShortcutCreated={vi.fn()}
        onShortcutDeleted={vi.fn()}
      />,
      "en"
    );

    const amountInput = screen.getByLabelText("Amount");
    expect(amountInput).toHaveAttribute("inputmode", "decimal");
    await waitFor(() => {
      expect(document.activeElement).toBe(amountInput);
    });
    expect(screen.getByText("Enter an amount to save")).toBeInTheDocument();

    // Add via quick chips + Clear check
    fireEvent.click(screen.getByRole("button", { name: "+100" }));
    fireEvent.click(screen.getByRole("button", { name: "+500" }));
    expect(amountInput).toHaveValue("600");
    expect(screen.getByText("Choose a category to save")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(amountInput).toHaveValue("");

    // Re-enter via chips & pick category from "More" modal
    fireEvent.click(screen.getByRole("button", { name: "+100" }));
    fireEvent.click(screen.getByRole("button", { name: "+50" }));

    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const allCatsDialog = screen.getByRole("dialog", { name: "All categories" });
    fireEvent.click(within(allCatsDialog).getByRole("button", { name: "Education" }));

    const saveBtn = screen.getByRole("button", { name: /Save ₹150/ });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(onTransactionSaved).toHaveBeenCalledTimes(1);
    });

    const db = getLocalDb();
    const savedRows = await db.transactions.toArray();
    const outboxRows = await db.outbox.toArray();
    expect(savedRows).toHaveLength(1);
    expect(savedRows[0]?.amount).toBe("150");
    expect(savedRows[0]?.category_id).toBe("cat-education");
    expect(outboxRows).toHaveLength(1);

    const statusBanner = screen.getByRole("status");
    expect(statusBanner).toHaveTextContent("Saved offline");
    expect(screen.getByLabelText("Amount")).toHaveValue("");

    // Undo deletes the saved row softly
    fireEvent.click(within(statusBanner).getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(onTransactionRemoved).toHaveBeenCalledWith(savedRows[0]!.id);
    });
    const afterUndo = await db.transactions.get(savedRows[0]!.id);
    expect(afterUndo?.deleted_at).not.toBeNull();
  });

  it("reduces Expense/Income segment with distinct options and shows Frequent row with shortcuts first, 1-tap fill, instant save, and duplicate sheet", async () => {
    const categories = createSampleCategories();
    const shortcuts: LocalShortcut[] = [
      {
        id: "sc-1",
        user_id: TEST_USER_ID,
        household_id: null,
        name: "Auto Fare",
        amount: "80.00",
        category_id: "cat-transport",
        type: "expense",
        need_want: "need",
        is_private: false,
        sort_order: 1,
        deleted_at: null,
        updated_at: NOW_ISO,
      },
    ];
    const historyTxs: LocalTransaction[] = [
      {
        id: "tx-hist-1",
        user_id: TEST_USER_ID,
        household_id: null,
        category_id: "cat-snacks",
        type: "expense",
        amount: "25.00",
        currency: "INR",
        item: "Tea",
        note: null,
        tx_date: "2026-04-03",
        tx_at: "2026-04-03T06:30:00.000Z",
        need_want: "want",
        is_private: false,
        source: "manual",
        client_tx_id: "tx-hist-1",
        recurring_rule_id: null,
        created_at: NOW_ISO,
        updated_at: NOW_ISO,
        deleted_at: null,
      },
      {
        id: "tx-hist-2",
        user_id: TEST_USER_ID,
        household_id: null,
        category_id: "cat-snacks",
        type: "expense",
        amount: "25.00",
        currency: "INR",
        item: "Tea",
        note: null,
        tx_date: "2026-04-04",
        tx_at: "2026-04-04T06:30:00.000Z",
        need_want: "want",
        is_private: false,
        source: "manual",
        client_tx_id: "tx-hist-2",
        recurring_rule_id: null,
        created_at: NOW_ISO,
        updated_at: NOW_ISO,
        deleted_at: null,
      },
    ];

    const db = getLocalDb();
    await db.transactions.bulkPut(historyTxs);

    const onTransactionSaved = vi.fn();

    renderWithProviders(
      <QuickAddForm
        mode="page"
        userId={TEST_USER_ID}
        settings={createSettings("en")}
        categories={categories}
        shortcuts={shortcuts}
        transactions={historyTxs}
        hasHousehold={false}
        initialDate="2026-04-04"
        onTransactionSaved={onTransactionSaved}
        onTransactionRemoved={vi.fn()}
        onShortcutCreated={vi.fn()}
        onShortcutDeleted={vi.fn()}
      />,
      "en"
    );

    const frequentSection = screen.getByRole("region", {
      name: "Shortcuts & Frequent",
    });
    const frequentButtons = within(frequentSection).getAllByRole("button");
    expect(frequentButtons[0]).toHaveTextContent("Auto Fare");

    // 1-tap fill from learned item "Tea"
    fireEvent.click(within(frequentSection).getByRole("button", { name: /^Tea/ }));
    expect(screen.getByLabelText("Amount")).toHaveValue("25");
    expect(screen.getByRole("button", { name: "Snacks" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Clicking Save with matching date+amount+item triggers Duplicate bottom sheet
    fireEvent.click(screen.getByRole("button", { name: /Save ₹25/ }));
    const dupDialog = await screen.findByRole("dialog", {
      name: "Possible duplicate",
    });
    fireEvent.click(within(dupDialog).getByRole("button", { name: "Add anyway" }));

    await waitFor(() => {
      expect(onTransactionSaved).toHaveBeenCalledTimes(1);
    });

    // Instant save button on Frequent item saves immediately without duplicate block
    fireEvent.click(screen.getByLabelText("Instant save Auto Fare"));
    await waitFor(() => {
      expect(onTransactionSaved).toHaveBeenCalledTimes(2);
    });

    // Switch segment to Income shows Salary/Income tile and saves choice in sessionStorage
    fireEvent.click(screen.getByRole("button", { name: "Income" }));
    expect(screen.getByRole("button", { name: "Salary/Income" })).toBeInTheDocument();
    expect(window.sessionStorage.getItem("mm_session_tx_type")).toBe("income");
  });

  it("opens QuickAddSheet from FloatingAddButton and saves transactions offline", async () => {
    const categories = createSampleCategories();
    const onTransactionSaved = vi.fn();

    function Host() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <FloatingAddButton onClick={() => setOpen(true)} />
          <QuickAddSheet
            open={open}
            onClose={() => setOpen(false)}
            userId={TEST_USER_ID}
            settings={createSettings("en")}
            categories={categories}
            shortcuts={[]}
            transactions={[]}
            hasHousehold={false}
            onTransactionSaved={onTransactionSaved}
            onTransactionRemoved={vi.fn()}
            onShortcutCreated={vi.fn()}
            onShortcutDeleted={vi.fn()}
          />
        </>
      );
    }

    renderWithProviders(<Host />, "en");

    fireEvent.click(screen.getByRole("button", { name: "Open Quick Add" }));
    const sheet = screen.getByRole("dialog", { name: "Quick Add" });
    expect(sheet).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole("button", { name: "+500" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Food" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /Save ₹500/ }));

    await waitFor(() => {
      expect(onTransactionSaved).toHaveBeenCalledTimes(1);
    });

    const db = getLocalDb();
    expect(await db.outbox.count()).toBe(1);

    fireEvent.click(within(sheet).getByRole("button", { name: "Close Quick Add" }));
    expect(screen.queryByRole("dialog", { name: "Quick Add" })).not.toBeInTheDocument();
  });
});
