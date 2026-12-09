import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  detectUnusualSpendingCandidates,
  evaluateUserUnusualSpendingAlerts,
  shiftIsoDateDays,
  type AlertCategoryInput,
  type AlertTxInput,
} from "@/lib/alerts/unusual-spending";
import {
  unusualAlertFeedbackSchema,
  unusualAlertSensitivitySchema,
} from "@/lib/validation/phase7";
import { settingsPatchSchema } from "@/lib/validation/phase1";
import { GET as unusualCronGet } from "@/app/api/cron/unusual-alerts/route";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const CAT_FOOD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CAT_FUEL = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const CATEGORIES: AlertCategoryInput[] = [
  { id: CAT_FOOD, system_key: "food", name: "Food", is_custom_name: false },
  {
    id: CAT_FUEL,
    system_key: "transport_fuel",
    name: "Transport/Fuel",
    is_custom_name: false,
  },
];

function makeBaselineDays(params: {
  targetDate: string;
  daysBack: number;
  dailyAmount: string;
  categoryId?: string;
}): AlertTxInput[] {
  const txs: AlertTxInput[] = [];
  for (let i = 1; i <= params.daysBack; i += 1) {
    const d = shiftIsoDateDays(params.targetDate, -i);
    txs.push({
      id: `tx-base-${i}`,
      user_id: USER_A,
      category_id: params.categoryId ?? CAT_FOOD,
      type: "expense",
      amount: params.dailyAmount,
      currency: "INR",
      item: "Daily Meal",
      tx_date: d,
      deleted_at: null,
    });
  }
  return txs;
}

describe("Phase 7 — Rule-based Unusual Spending Alerts (No AI)", () => {
  it("stays silent when user has fewer than 14 days of history even on a huge spike", () => {
    const targetDate = "2026-12-09";
    const youngHistory = makeBaselineDays({
      targetDate,
      daysBack: 10,
      dailyAmount: "100.00",
    });
    youngHistory.push({
      id: "tx-huge",
      user_id: USER_A,
      category_id: CAT_FOOD,
      type: "expense",
      amount: "25000.00",
      currency: "INR",
      item: "Huge Banquet",
      tx_date: targetDate,
      deleted_at: null,
    });

    const alerts = detectUnusualSpendingCandidates({
      userId: USER_A,
      targetDate,
      earliestDate: shiftIsoDateDays(targetDate, -10),
      transactions: youngHistory,
      categories: CATEGORIES,
      sensitivity: "high",
    });

    expect(alerts).toEqual([]);
  });

  it("stays completely silent on normal everyday spending", () => {
    const targetDate = "2026-12-09";
    // Build 3 prior months + current month steady ~3000/month food (100/day variance 90..110)
    const txs: AlertTxInput[] = [];
    for (let i = 1; i <= 30; i += 1) {
      const d = shiftIsoDateDays(targetDate, -i);
      txs.push({
        id: `tx-norm-${i}`,
        user_id: USER_A,
        category_id: CAT_FOOD,
        type: "expense",
        amount: i % 2 === 0 ? "110.00" : "90.00",
        currency: "INR",
        item: "Meals",
        tx_date: d,
        deleted_at: null,
      });
    }
    txs.push({
      id: "tx-today-normal",
      user_id: USER_A,
      category_id: CAT_FOOD,
      type: "expense",
      amount: "105.00",
      currency: "INR",
      item: "Lunch",
      tx_date: targetDate,
      deleted_at: null,
    });

    const alerts = detectUnusualSpendingCandidates({
      userId: USER_A,
      targetDate,
      transactions: txs,
      categories: CATEGORIES,
      sensitivity: "medium",
    });

    expect(alerts).toEqual([]);
  });

  it("detects daily total above mean + 2 standard deviations and single expense outlier cleanly", () => {
    const targetDate = "2026-12-09";
    const txs = makeBaselineDays({
      targetDate,
      daysBack: 30,
      dailyAmount: "100.00",
      categoryId: CAT_FOOD,
    });
    // Vary alternating days cleanly so stdDev > 0
    txs.forEach((tx, idx) => {
      tx.amount = idx % 2 === 0 ? "120.00" : "80.00";
    });

    txs.push({
      id: "tx-spike-1",
      user_id: USER_A,
      category_id: CAT_FOOD,
      type: "expense",
      amount: "650.00",
      currency: "INR",
      item: "Team Dinner",
      tx_date: targetDate,
      deleted_at: null,
    });

    const alerts = detectUnusualSpendingCandidates({
      userId: USER_A,
      targetDate,
      transactions: txs,
      categories: CATEGORIES,
      sensitivity: "medium",
      currency: "INR",
      numberFormat: "indian",
      locale: "en",
    });

    const types = alerts.map((a) => a.ruleType);
    expect(types).toContain("daily_spike");
    expect(types).toContain("single_expense");
    const single = alerts.find((a) => a.ruleType === "single_expense")!;
    expect(single.body).toContain("Team Dinner");
    expect(single.link).toContain(`categoryId=${CAT_FOOD}`);
  });

  it("triggers category_spike cleanly when category exceeds 50% above 3-month average and respects sensitivity levels", () => {
    const targetDate = "2026-12-09";
    const txs: AlertTxInput[] = [
      // Prior 3 months: Sep, Oct, Nov — exactly 3000/month in Food => avg = 3000
      {
        id: "sep-food",
        user_id: USER_A,
        category_id: CAT_FOOD,
        type: "expense",
        amount: "3000.00",
        item: "Sep Food",
        tx_date: "2026-09-10",
      },
      {
        id: "oct-food",
        user_id: USER_A,
        category_id: CAT_FOOD,
        type: "expense",
        amount: "3000.00",
        item: "Oct Food",
        tx_date: "2026-10-10",
      },
      {
        id: "nov-food",
        user_id: USER_A,
        category_id: CAT_FOOD,
        type: "expense",
        amount: "3000.00",
        item: "Nov Food",
        tx_date: "2026-11-10",
      },
      // Exact +50% edge test on Fuel: avg = 1000, current = 1500 -> should NOT trigger on medium (> 50% required)
      {
        id: "sep-fuel",
        user_id: USER_A,
        category_id: CAT_FUEL,
        type: "expense",
        amount: "1000.00",
        item: "Sep Fuel",
        tx_date: "2026-09-12",
      },
      {
        id: "oct-fuel",
        user_id: USER_A,
        category_id: CAT_FUEL,
        type: "expense",
        amount: "1000.00",
        item: "Oct Fuel",
        tx_date: "2026-10-12",
      },
      {
        id: "nov-fuel",
        user_id: USER_A,
        category_id: CAT_FUEL,
        type: "expense",
        amount: "1000.00",
        item: "Nov Fuel",
        tx_date: "2026-11-12",
      },
      {
        id: "dec-fuel",
        user_id: USER_A,
        category_id: CAT_FUEL,
        type: "expense",
        amount: "1500.00",
        item: "Dec Fuel",
        tx_date: "2026-12-09",
      },
      // Current Dec Food: 4800 (+60% above 3000 average) -> triggers on medium & high, silent on low (> 100%)
      {
        id: "dec-food",
        user_id: USER_A,
        category_id: CAT_FOOD,
        type: "expense",
        amount: "4800.00",
        item: "Dec Food Feast",
        tx_date: "2026-12-09",
      },
    ];

    const medAlerts = detectUnusualSpendingCandidates({
      userId: USER_A,
      targetDate,
      transactions: txs,
      categories: CATEGORIES,
      sensitivity: "medium",
    });
    const medFoodCat = medAlerts.find(
      (a) => a.ruleType === "category_spike" && a.categoryId === CAT_FOOD
    );
    const medFuelCat = medAlerts.find(
      (a) => a.ruleType === "category_spike" && a.categoryId === CAT_FUEL
    );
    expect(medFoodCat).toBeDefined();
    expect(medFoodCat!.body).toContain("Food is 60% higher than your 3-month average");
    expect(medFuelCat).toBeUndefined(); // exact 50% does not fire medium

    const highAlerts = detectUnusualSpendingCandidates({
      userId: USER_A,
      targetDate,
      transactions: txs,
      categories: CATEGORIES,
      sensitivity: "high",
    });
    expect(
      highAlerts.some(
        (a) => a.ruleType === "category_spike" && a.categoryId === CAT_FUEL
      )
    ).toBe(true); // +50% > +25% threshold on high

    const lowAlerts = detectUnusualSpendingCandidates({
      userId: USER_A,
      targetDate,
      transactions: txs,
      categories: CATEGORIES,
      sensitivity: "low",
    });
    expect(lowAlerts.some((a) => a.ruleType === "category_spike")).toBe(false);
  });

  it("stops repeat alerts when marked 'This is normal' while never mixing household members or non-expenses", () => {
    const targetDate = "2026-12-09";
    const txs: AlertTxInput[] = [
      ...makeBaselineDays({
        targetDate,
        daysBack: 25,
        dailyAmount: "150.00",
        categoryId: CAT_FOOD,
      }),
      {
        id: "tx-goal-transfer",
        user_id: USER_A,
        category_id: null,
        type: "goal_transfer",
        amount: "50000.00",
        tx_date: targetDate,
      },
      {
        id: "tx-income",
        user_id: USER_A,
        category_id: null,
        type: "income",
        amount: "95000.00",
        tx_date: targetDate,
      },
      {
        id: "tx-partner-huge",
        user_id: USER_B,
        category_id: CAT_FUEL,
        type: "expense",
        amount: "88000.00",
        tx_date: targetDate,
      },
      {
        id: "tx-user-spike",
        user_id: USER_A,
        category_id: CAT_FOOD,
        type: "expense",
        amount: "2000.00",
        item: "Catering",
        tx_date: targetDate,
      },
    ];

    const first = detectUnusualSpendingCandidates({
      userId: USER_A,
      targetDate,
      transactions: txs,
      categories: CATEGORIES,
    });
    expect(first.length).toBeGreaterThanOrEqual(2);
    expect(first.every((a) => a.categoryId !== CAT_FUEL)).toBe(true);

    // Suppress both triggered patterns via 'This is normal'
    const suppressed = new Set(first.map((f) => f.patternKey));
    const second = detectUnusualSpendingCandidates({
      userId: USER_A,
      targetDate,
      transactions: txs,
      categories: CATEGORIES,
      suppressedPatterns: suppressed,
    });
    expect(second).toEqual([]);
  });

  it("deduplicates alerts via alert_dispatch_log so repeated evaluations never duplicate notifications", async () => {
    const targetDate = "2026-12-09";
    const txs = [
      ...makeBaselineDays({
        targetDate,
        daysBack: 20,
        dailyAmount: "100.00",
        categoryId: CAT_FOOD,
      }),
      {
        id: "tx-outlier",
        user_id: USER_A,
        category_id: CAT_FOOD,
        type: "expense" as const,
        amount: "1500.00",
        currency: "INR",
        item: "Party",
        tx_date: targetDate,
        deleted_at: null,
      },
    ];

    const claimedKeys = new Set<string>();
    const insertedNotifications: Array<Record<string, unknown>> = [];
    const insertedAlerts: Array<Record<string, unknown>> = [];

    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "transactions") {
          return {
            select: (cols: string) => ({
              eq: () => ({
                is: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({
                        data: { tx_date: shiftIsoDateDays(targetDate, -20) },
                      }),
                    }),
                  }),
                }),
                eq: () => ({
                  is: () => ({
                    gte: () => ({
                      lte: async () => ({ data: txs }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "categories") {
          return {
            select: () => ({
              eq: async () => ({ data: CATEGORIES }),
            }),
          };
        }
        if (table === "unusual_alert_feedback") {
          return {
            select: () => ({
              eq: async () => ({ data: [] }),
            }),
          };
        }
        if (table === "push_subscriptions") {
          return {
            select: () => ({
              eq: async () => ({ data: [] }),
            }),
          };
        }
        if (table === "alert_dispatch_log") {
          return {
            insert: async (row: { alert_key: string }) => {
              if (claimedKeys.has(row.alert_key)) {
                return { error: { code: "23505", message: "duplicate" } };
              }
              claimedKeys.add(row.alert_key);
              return { error: null };
            },
          };
        }
        if (table === "notifications") {
          return {
            insert: (row: Record<string, unknown>) => ({
              select: () => ({
                single: async () => {
                  const id = `notif-${insertedNotifications.length + 1}`;
                  insertedNotifications.push({ ...row, id });
                  return { data: { id }, error: null };
                },
              }),
            }),
          };
        }
        if (table === "unusual_alerts") {
          return {
            insert: async (row: Record<string, unknown>) => {
              insertedAlerts.push(row);
              return { error: null };
            },
          };
        }
        return {};
      }),
    } as unknown as SupabaseClient;

    const settingsStub = {
      user_id: USER_A,
      language: "en",
      currency: "INR",
      number_format: "indian",
      timezone: "Asia/Kolkata",
      quiet_hours_start: null,
      quiet_hours_end: null,
      telegram_enabled: false,
      telegram_chat_id: null,
      unusual_alerts_enabled: true,
      unusual_alert_sensitivity: "medium",
      unusual_alerts_push_enabled: false,
    };

    const run1 = await evaluateUserUnusualSpendingAlerts(
      mockSupabase,
      USER_A,
      new Date(`${targetDate}T10:00:00Z`),
      settingsStub,
      targetDate
    );
    expect(run1.alertsCreated).toBeGreaterThanOrEqual(1);
    const countAfterFirst = insertedNotifications.length;
    expect(insertedAlerts.length).toBe(countAfterFirst);

    const run2 = await evaluateUserUnusualSpendingAlerts(
      mockSupabase,
      USER_A,
      new Date(`${targetDate}T11:00:00Z`),
      settingsStub,
      targetDate
    );
    expect(run2.alertsCreated).toBe(0);
    expect(insertedNotifications).toHaveLength(countAfterFirst);
    expect(insertedAlerts).toHaveLength(countAfterFirst);
  });

  it("validates Phase 7 schemas, omits Vercel crons, and rejects unauthorized cron requests", async () => {
    expect(unusualAlertSensitivitySchema.safeParse("medium").success).toBe(true);
    expect(unusualAlertSensitivitySchema.safeParse("ai_auto").success).toBe(false);
    expect(
      settingsPatchSchema.safeParse({
        unusual_alerts_enabled: false,
        unusual_alert_sensitivity: "low",
        unusual_alerts_push_enabled: false,
      }).success
    ).toBe(true);
    expect(unusualAlertFeedbackSchema.safeParse({ action: "normal" }).success).toBe(
      false
    );
    expect(
      unusualAlertFeedbackSchema.safeParse({
        alertId: USER_A,
        action: "normal",
      }).success
    ).toBe(true);

    const vercelConfig = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf8")
    ) as Record<string, unknown>;
    expect(vercelConfig.crons).toBeUndefined();

    const unauth = await unusualCronGet(
      new Request("http://localhost:3000/api/cron/unusual-alerts")
    );
    expect(unauth.status).toBe(401);
  });
});
