// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import enMessages from "@/messages/en.json";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { QuickAddForm } from "@/components/transactions/quick-add-form";
import { EditTransactionModal } from "@/components/transactions/edit-transaction-modal";
import { ExportCard } from "@/components/export/export-card";
import { DecisionPanelCard } from "@/components/dashboard/decision-panel-card";
import { ImportClient } from "@/components/import/import-client";
import type { LocalCategory, LocalSettings, LocalTransaction } from "@/lib/offline/db";

vi.mock("next/navigation", () => ({
  usePathname: () => "/add",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const USER_ID = "user-phase5-ui";
const TODAY = "2026-12-07";
const RAW_KEY_RE = new RegExp(
  `\\b(${Object.keys(enMessages).join("|")})\\.[a-zA-Z0-9_.]+\\b`
);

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
  updated_at: "2026-12-01T00:00:00.000Z",
};

const CATEGORIES: LocalCategory[] = [
  {
    id: "cat-snacks",
    user_id: USER_ID,
    household_id: null,
    system_key: "snacks",
    name: "Snacks",
    is_custom_name: false,
    icon: "coffee",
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

const SAMPLE_TX: LocalTransaction = {
  id: "11111111-1111-4111-8111-111111111111",
  user_id: USER_ID,
  household_id: null,
  category_id: "cat-snacks",
  type: "expense",
  amount: "450.00",
  currency: "INR",
  item: "Tea & Samosa",
  note: null,
  tx_date: TODAY,
  tx_at: `${TODAY}T10:00:00.000Z`,
  need_want: "want",
  is_private: false,
  source: "voice",
  client_tx_id: "22222222-2222-4222-8222-222222222222",
  recurring_rule_id: null,
  created_at: `${TODAY}T10:00:00.000Z`,
  updated_at: `${TODAY}T10:00:00.000Z`,
  deleted_at: null,
};

function renderWithProviders(
  ui: React.ReactElement,
  locale: "en" | "ta" | "hi" = "en"
) {
  return render(
    <ThemeProvider initialPalette="green" initialTheme="light">
      <I18nProvider initialLocale={locale}>{ui}</I18nProvider>
    </ThemeProvider>
  );
}

describe("Phase 5 UI Components — Voice, Receipts, Import, Export, Insights", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((q: string) => ({
        matches: false,
        media: q,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  });

  it("hides voice mic and shows unsupported hint when SpeechRecognition is unavailable", () => {
    const onSave = vi.fn();
    renderWithProviders(
      <QuickAddForm
        mode="page"
        userId={USER_ID}
        settings={SETTINGS}
        categories={CATEGORIES}
        shortcuts={[]}
        transactions={[]}
        hasHousehold={false}
        onTransactionSaved={onSave}
        onTransactionRemoved={vi.fn()}
        onShortcutCreated={vi.fn()}
        onShortcutDeleted={vi.fn()}
      />
    );

    expect(
      screen.queryByRole("button", { name: /Speak transaction entry/i })
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Voice entry isn't supported/i)).toBeInTheDocument();
  });

  it("populates QuickAddForm from spoken text via mic button and NEVER auto-saves", async () => {
    const instances: Array<{
      lang: string;
      onresult: ((e: unknown) => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    }> = [];

    class MockSpeechRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror = null;
      onend: (() => void) | null = null;
      start = () => {
        instances.push(this);
      };
      stop = vi.fn();
      abort = vi.fn();
    }

    (window as unknown as Record<string, unknown>).SpeechRecognition =
      MockSpeechRecognition;

    const onSave = vi.fn();
    renderWithProviders(
      <QuickAddForm
        mode="page"
        userId={USER_ID}
        settings={SETTINGS}
        categories={CATEGORIES}
        shortcuts={[]}
        transactions={[]}
        hasHousehold={false}
        onTransactionSaved={onSave}
        onTransactionRemoved={vi.fn()}
        onShortcutCreated={vi.fn()}
        onShortcutDeleted={vi.fn()}
      />
    );

    const micBtn = screen.getByRole("button", { name: /Speak transaction entry/i });
    fireEvent.click(micBtn);

    expect(instances).toHaveLength(1);
    expect(instances[0]!.lang).toBe("en-IN");

    instances[0]!.onresult?.({
      results: [{ 0: { transcript: "coffee 85 today" }, isFinal: true }],
    });

    await waitFor(() => {
      expect(screen.getByLabelText("Smart entry")).toHaveValue("coffee 85 today");
    });
    expect(screen.getByText("Looks right?")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("loads signed URL receipts and supports deletion in EditTransactionModal", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (
        url.endsWith("/receipts") &&
        (!init || !init.method || init.method === "GET")
      ) {
        return new Response(
          JSON.stringify({
            receipts: [
              {
                id: "rec-1",
                file_name: "cafe-bill.webp",
                mime_type: "image/webp",
                file_size: 45000,
                signedUrl: "https://storage.local/signed/cafe-bill.webp",
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/receipts/rec-1") && init?.method === "DELETE") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(
      <EditTransactionModal
        transaction={SAMPLE_TX}
        categories={CATEGORIES}
        hasHousehold={false}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    const img = await screen.findByAltText("cafe-bill.webp");
    expect(img).toHaveAttribute("src", "https://storage.local/signed/cafe-bill.webp");

    fireEvent.click(screen.getByRole("button", { name: /Remove receipt/i }));
    await waitFor(() => {
      expect(screen.queryByAltText("cafe-bill.webp")).not.toBeInTheDocument();
    });
  });

  it("renders ExportCard and DecisionPanelCard cleanly across en, ta, and hi without raw translation keys", () => {
    for (const loc of ["en", "ta", "hi"] as const) {
      const { container, unmount } = renderWithProviders(
        <div>
          <ExportCard
            transactions={[SAMPLE_TX]}
            categories={CATEGORIES}
            currency="INR"
            numberFormat="indian"
            todayDate={TODAY}
          />
          <DecisionPanelCard
            loading={false}
            error={false}
            insights={[
              {
                id: "cut-third",
                kind: "cut_third_savings",
                title:
                  "Snacks cost ₹1,200 this month. Cutting it by a third would save ₹400.",
                href: "/budget",
                tone: "info",
              },
            ]}
            onRetry={vi.fn()}
          />
        </div>,
        loc
      );
      expect(container.textContent).not.toMatch(RAW_KEY_RE);
      unmount();
    }
  });

  it("renders ImportClient UPI & Excel tabs and recent-batch Undo control cleanly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/import/mappings")) {
          return new Response(
            JSON.stringify({
              mappings: [],
              activeBatches: [
                {
                  id: "batch-1",
                  source: "upi_bank",
                  file_name: "bank-dec.txt",
                  added_count: 2,
                  skipped_count: 0,
                  needs_review_count: 0,
                  created_at: "2026-12-07T08:00:00Z",
                  expires_at: "2026-12-08T08:00:00Z",
                  undone_at: null,
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const { container } = renderWithProviders(
      <ImportClient
        userId={USER_ID}
        userEmail="user@example.test"
        initialSettings={SETTINGS}
        initialCategories={CATEGORIES}
      />
    );

    expect(await screen.findByText(/Undo this import/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Statement or SMS lines"), {
      target: { value: "05/12/2026 Paid Rs 240 to Swiggy" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Review parsed rows/i }));

    expect(await screen.findByText(/1 ready to import/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Excel \/ CSV/i }));
    expect(screen.getByText(/CSV template/i)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(RAW_KEY_RE);
  });
});
