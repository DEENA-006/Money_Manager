// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { AppShell } from "@/components/layout/app-shell";
import { PushPermissionCard } from "@/components/notifications/push-permission-card";
import { InstallGuideClient } from "@/components/pwa/install-guide-client";
import {
  buildDailyReminderCopy,
  computeWeeklySummaryStats,
  getLocalClockInTimezone,
  isInQuietHours,
  matchScheduledAnchorDate,
  matchWeeklySummaryLocalDate,
  parseTimeToMinutes,
  runScheduledReminders,
} from "@/lib/reminders/scheduler";
import { settingsPatchSchema } from "@/lib/validation/phase1";
import {
  notificationsReadSchema,
  pushSubscriptionSchema,
} from "@/lib/validation/phase2";
import type { SupabaseClient } from "@supabase/supabase-js";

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

const { sendNotificationMock, setVapidDetailsMock } = vi.hoisted(() => ({
  sendNotificationMock: vi.fn(),
  setVapidDetailsMock: vi.fn(),
}));

vi.mock("web-push", () => ({
  setVapidDetails: setVapidDetailsMock,
  sendNotification: sendNotificationMock,
}));

function renderWrapped(ui: React.ReactElement, locale: "en" | "ta" | "hi" = "en") {
  return render(
    <ThemeProvider initialTheme="light" initialPalette="green">
      <I18nProvider initialLocale={locale}>{ui}</I18nProvider>
    </ThemeProvider>
  );
}

describe("Phase 2 Scheduler, Quiet Hours, Weekly Summary & Validation", () => {
  it("converts UTC timestamps accurately across timezones and matches 15-minute reminder & 2h nudge windows", () => {
    expect(parseTimeToMinutes("18:00:00")).toBe(1080);
    expect(parseTimeToMinutes("invalid")).toBeNull();

    // 2026-12-06 12:35 UTC = 18:05 IST (Asia/Kolkata UTC+5:30)
    const istClock = getLocalClockInTimezone(
      new Date("2026-12-06T12:35:00.000Z"),
      "Asia/Kolkata"
    );
    expect(istClock.localDate).toBe("2026-12-06");
    expect(istClock.weekday).toBe("sunday");
    expect(istClock.hour).toBe(18);
    expect(istClock.minute).toBe(5);
    expect(matchScheduledAnchorDate(istClock, "18:00", 0)).toBe("2026-12-06");
    expect(matchScheduledAnchorDate(istClock, "17:40", 0)).toBeNull();

    // Overnight 2h nudge wrap: 22:30 reminder on 2026-12-05 fires nudge at 00:35 on 2026-12-06
    const earlyMorningClock = {
      localDate: "2026-12-06",
      weekday: "sunday" as const,
      hour: 0,
      minute: 35,
      minutesOfDay: 35,
    };
    expect(matchScheduledAnchorDate(earlyMorningClock, "22:30", 120)).toBe(
      "2026-12-05"
    );

    // Weekly summary match on Sunday 19:00 checked at 19:08 IST
    const sundayEveningClock = {
      localDate: "2026-12-06",
      weekday: "sunday" as const,
      hour: 19,
      minute: 8,
      minutesOfDay: 19 * 60 + 8,
    };
    expect(matchWeeklySummaryLocalDate(sundayEveningClock, "sunday", "19:00:00")).toBe(
      "2026-12-06"
    );
    expect(
      matchWeeklySummaryLocalDate(sundayEveningClock, "monday", "19:00:00")
    ).toBeNull();
  });

  it("enforces same-day and overnight quiet hours accurately", () => {
    // Overnight 22:00 - 07:00
    expect(isInQuietHours(23 * 60, "22:00", "07:00")).toBe(true);
    expect(isInQuietHours(6 * 60 + 59, "22:00", "07:00")).toBe(true);
    expect(isInQuietHours(7 * 60, "22:00", "07:00")).toBe(false);
    expect(isInQuietHours(18 * 60, "22:00", "07:00")).toBe(false);

    // Same-day 13:00 - 15:00
    expect(isInQuietHours(13 * 60 + 30, "13:00", "15:00")).toBe(true);
    expect(isInQuietHours(15 * 60, "13:00", "15:00")).toBe(false);
  });

  it("computes exact integer minor-unit weekly spend and translated top category without floats", () => {
    const statsEn = computeWeeklySummaryStats(
      [
        { amount: "125.50", category_id: "c1" },
        { amount: "274.50", category_id: "c2" },
        { amount: "300.00", category_id: "c1" },
      ],
      [
        { id: "c1", name: "Food", system_key: "food", is_custom_name: false },
        { id: "c2", name: "Rent", system_key: "rent", is_custom_name: false },
      ],
      { currency: "INR", numberFormat: "indian", locale: "en" }
    );

    expect(statsEn.totalMinor).toBe(BigInt(70000));
    expect(statsEn.topCategoryLabel).toBe("Food");
    expect(statsEn.formattedTotal).toContain("700");

    const statsTa = computeWeeklySummaryStats(
      [{ amount: "300.00", category_id: "c1" }],
      [{ id: "c1", name: "Food", system_key: "food", is_custom_name: false }],
      { currency: "INR", numberFormat: "indian", locale: "ta" }
    );
    expect(statsTa.topCategoryLabel).toBe("உணவு");
  });

  it("rotates reminder copy cleanly across English and Tamil", () => {
    const enCopy = buildDailyReminderCopy("en", "2026-12-06", "reminder");
    const taCopy = buildDailyReminderCopy("ta", "2026-12-06", "nudge");
    expect(enCopy.title.length).toBeGreaterThan(3);
    expect(taCopy.title).toContain("இன்றைய");
  });

  it("validates Phase 2 Zod schemas cleanly", () => {
    expect(
      settingsPatchSchema.safeParse({
        weekly_summary_enabled: true,
        weekly_summary_day: "friday",
        weekly_summary_time: "20:00",
        quiet_hours_start: "22:30",
        quiet_hours_end: "06:30",
        telegram_enabled: true,
      }).success
    ).toBe(true);

    expect(
      settingsPatchSchema.safeParse({
        quiet_hours_start: "25:99",
      }).success
    ).toBe(false);

    expect(
      pushSubscriptionSchema.safeParse({
        endpoint: "https://fcm.googleapis.com/fcm/send/abc",
        keys: {
          p256dh:
            "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
          auth: "tBHItJI5svbpez7KI4CCXg",
        },
      }).success
    ).toBe(true);

    expect(
      pushSubscriptionSchema.safeParse({
        endpoint: "http://insecure.example.com/push",
        keys: { p256dh: "1234567890123", auth: "123456789" },
      }).success
    ).toBe(false);

    expect(notificationsReadSchema.safeParse({ all: true }).success).toBe(true);
    expect(notificationsReadSchema.safeParse({}).success).toBe(false);
  });
});

describe("Cron Reminder Scheduler Batch Delivery, Nudge & Expired Cleanup", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "test-public-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "test-private-key");
    sendNotificationMock.mockReset();
    setVapidDetailsMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function createFakeAdminSupabase() {
    const reminderLogs: Array<{ user_id: string; local_date: string; type: string }> =
      [];
    const notifications: Array<Record<string, unknown>> = [];
    const deletedSubIds: string[] = [];

    const settingsRows = [
      // User 1: daily reminder at 18:00 IST (matches 12:35 UTC = 18:05 IST)
      {
        user_id: "u1",
        language: "en",
        currency: "INR",
        number_format: "indian",
        timezone: "Asia/Kolkata",
        reminder_time: "18:00:00",
        reminder_enabled: true,
        weekly_summary_enabled: false,
        weekly_summary_day: "sunday",
        weekly_summary_time: "19:00:00",
        quiet_hours_start: null,
        quiet_hours_end: null,
        telegram_enabled: false,
        telegram_chat_id: null,
      },
      // User 2: nudge target 16:00 IST + 2h = 18:00 IST, zero entries -> should get nudge!
      {
        user_id: "u2",
        language: "ta",
        currency: "INR",
        number_format: "indian",
        timezone: "Asia/Kolkata",
        reminder_time: "16:00:00",
        reminder_enabled: true,
        weekly_summary_enabled: true,
        weekly_summary_day: "sunday",
        weekly_summary_time: "18:00:00",
        quiet_hours_start: null,
        quiet_hours_end: null,
        telegram_enabled: false,
        telegram_chat_id: null,
      },
      // User 3: in quiet hours (17:00 - 20:00 IST) -> skipped completely!
      {
        user_id: "u3",
        language: "en",
        currency: "INR",
        number_format: "auto",
        timezone: "Asia/Kolkata",
        reminder_time: "18:00:00",
        reminder_enabled: true,
        weekly_summary_enabled: false,
        weekly_summary_day: "sunday",
        weekly_summary_time: "19:00:00",
        quiet_hours_start: "17:00:00",
        quiet_hours_end: "20:00:00",
        telegram_enabled: false,
        telegram_chat_id: null,
      },
    ];

    const pushSubscriptions = [
      {
        id: "sub-u1-ok",
        user_id: "u1",
        endpoint: "https://push/ok",
        p256dh: "k",
        auth: "a",
      },
      {
        id: "sub-u1-gone",
        user_id: "u1",
        endpoint: "https://push/gone",
        p256dh: "k",
        auth: "a",
      },
    ];

    const transactionsByUser: Record<
      string,
      Array<{ id: string; amount: string; category_id: string | null }>
    > = {
      u2: [], // zero transactions on Sunday? wait let's check date filter vs gte/lte!
    };

    const makeQueryBuilder = (table: string) => {
      const filters: Record<string, unknown> = {};
      let selectMode = true;
      let op: "select" | "insert" | "update" | "delete" = "select";
      let insertPayload: Record<string, unknown> | null = null;
      let inIds: string[] | null = null;

      const execute = async (): Promise<{
        data: unknown;
        error: { code?: string; message?: string } | null;
      }> => {
        if (table === "settings" && op === "select") {
          return { data: settingsRows, error: null };
        }
        if (table === "reminder_log" && op === "insert" && insertPayload) {
          const dup = reminderLogs.some(
            (r) =>
              r.user_id === insertPayload!.user_id &&
              r.local_date === insertPayload!.local_date &&
              r.type === insertPayload!.type
          );
          if (dup) {
            return { data: null, error: { code: "23505", message: "duplicate" } };
          }
          reminderLogs.push(
            insertPayload as { user_id: string; local_date: string; type: string }
          );
          return { data: insertPayload, error: null };
        }
        if (table === "notifications" && op === "insert" && insertPayload) {
          notifications.push(insertPayload);
          return { data: insertPayload, error: null };
        }
        if (table === "push_subscriptions" && op === "select") {
          return {
            data: pushSubscriptions.filter((s) => s.user_id === filters.user_id),
            error: null,
          };
        }
        if (table === "push_subscriptions" && op === "delete" && inIds) {
          deletedSubIds.push(...inIds);
          return { data: [], error: null };
        }
        if (table === "push_subscriptions" && op === "update") {
          return { data: [], error: null };
        }
        if (table === "transactions" && op === "select") {
          const uid = String(filters.user_id ?? "");
          return { data: transactionsByUser[uid] ?? [], error: null };
        }
        if (table === "daily_logs" && op === "select") {
          return { data: [], error: null };
        }
        if (table === "categories" && op === "select") {
          return {
            data: [
              { id: "c1", name: "Food", system_key: "food", is_custom_name: false },
            ],
            error: null,
          };
        }
        return { data: selectMode ? [] : null, error: null };
      };

      const chain = {
        select: () => {
          selectMode = true;
          return chain;
        },
        insert: (payload: Record<string, unknown>) => {
          op = "insert";
          insertPayload = payload;
          return execute();
        },
        update: () => {
          op = "update";
          return chain;
        },
        delete: () => {
          op = "delete";
          return chain;
        },
        or: () => chain,
        order: () => chain,
        range: () => execute(),
        limit: () => execute(),
        is: () => chain,
        gte: () => chain,
        lte: () => execute(),
        in: (_col: string, vals: string[]) => {
          inIds = vals;
          return chain;
        },
        eq: (col: string, val: unknown) => {
          filters[col] = val;
          if (
            op === "select" &&
            (table === "push_subscriptions" || table === "categories")
          ) {
            return execute();
          }
          if ((op === "delete" || op === "update") && col === "user_id") {
            return execute();
          }
          return chain;
        },
      };

      return chain;
    };

    return {
      client: { from: (t: string) => makeQueryBuilder(t) } as unknown as SupabaseClient,
      reminderLogs,
      notifications,
      deletedSubIds,
    };
  }

  it("delivers reminders, nudges & weekly summaries, deduplicates repeats, and deletes 410 subscriptions", async () => {
    sendNotificationMock.mockImplementation(async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith("/gone")) {
        const err = new Error("Gone") as Error & { statusCode: number };
        err.statusCode = 410;
        throw err;
      }
      return { statusCode: 201 };
    });

    const fake = createFakeAdminSupabase();
    // 2026-12-06 12:35 UTC = Sunday 18:05 IST
    const nowUtc = new Date("2026-12-06T12:35:00.000Z");

    const firstRun = await runScheduledReminders(fake.client, nowUtc);
    expect(firstRun.processedUsers).toBe(3);
    expect(firstRun.remindersSent).toBe(1); // u1 only (u3 is in quiet hours)
    expect(firstRun.nudgesSent).toBe(1); // u2 has 0 tx & 0 daily_logs
    expect(firstRun.weeklySummariesSent).toBe(1); // u2 Sunday 18:00
    expect(firstRun.pushSent).toBe(1);
    expect(firstRun.pushRemoved).toBe(1);
    expect(fake.deletedSubIds).toContain("sub-u1-gone");
    expect(fake.notifications).toHaveLength(3);
    expect(fake.notifications[0].link).toBe("/add");

    // Second run inside same 15-minute window sends zero duplicates
    const secondRun = await runScheduledReminders(fake.client, nowUtc);
    expect(secondRun.remindersSent).toBe(0);
    expect(secondRun.nudgesSent).toBe(0);
    expect(secondRun.weeklySummariesSent).toBe(0);
  });
});

describe("Notification Bell, Push Permission Card & Install Guide UI", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("loads live unread notifications in Top-Bar Bell dropdown and marks all as read", async () => {
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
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

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/notifications/read")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/api/notifications")) {
        return new Response(
          JSON.stringify({
            notifications: [
              {
                id: "11111111-1111-4111-8111-111111111111",
                type: "reminder",
                title: "Quick money check-in",
                body: "Take 10 seconds to log today's expenses.",
                link: "/add",
                read_at: null,
                created_at: "2026-12-06T12:00:00.000Z",
              },
            ],
            unreadCount: 1,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWrapped(
      <AppShell userId="u-test" userEmail="a@b.com" timezone="Asia/Kolkata">
        <div>Body</div>
      </AppShell>
    );

    await waitFor(() => {
      expect(
        screen.getAllByRole("button", { name: "Notifications (1)" }).length
      ).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Notifications (1)" })[0]);
    expect(
      (await screen.findAllByText("Quick money check-in")).length
    ).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getAllByRole("button", { name: "Mark all read" })[0]);
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) =>
          String(u).includes("/api/notifications/read")
        )
      ).toBe(true);
    });
  });

  it("renders PushPermissionCard device list and allows removing a subscribed device", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/push/subscriptions/dev-1") && init?.method === "DELETE") {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          devices: [
            {
              id: "dev-1",
              user_agent: "Mozilla/5.0 Chrome Android",
              created_at: "2026-12-05T10:00:00.000Z",
              last_seen_at: "2026-12-06T10:00:00.000Z",
            },
          ],
          pushConfigured: true,
          vapidPublicKey: "test-vapid",
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWrapped(<PushPermissionCard timezone="Asia/Kolkata" />);

    expect(await screen.findByText("Chrome · Android")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("remove-push-device-dev-1"));

    await waitFor(() => {
      expect(screen.queryByText("Chrome · Android")).not.toBeInTheDocument();
    });
  });

  it("renders Install Guide with Android and iPhone Safari instructions including iOS 16.4 push requirement", () => {
    renderWrapped(<InstallGuideClient />, "en");
    expect(screen.getByTestId("install-android-card")).toBeInTheDocument();
    expect(screen.getByTestId("install-ios-card")).toBeInTheDocument();
    expect(screen.getByText(/iOS 16\.4\+/i)).toBeInTheDocument();

    cleanup();
    renderWrapped(<InstallGuideClient />, "ta");
    expect(screen.getByText("Money Manager செயலியை நிறுவுக")).toBeInTheDocument();
    expect(screen.getByText(/iOS 16\.4\+/i)).toBeInTheDocument();
  });
});
