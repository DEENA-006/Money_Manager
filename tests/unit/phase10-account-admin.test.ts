import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canUseScheduledMonthlyReportEmail,
  normalizeUserPlan,
} from "@/lib/account/plan";
import { isOwnerUser, normalizeAdminMetricsRow } from "@/lib/admin/owner";
import {
  createReauthToken,
  isRecentAuthSatisfied,
  isReauthTokenValid,
} from "@/lib/account/reauth";
import {
  purgeSingleUserAccount,
  runAccountDeletionsCron,
} from "@/lib/account/deletion";
import { runMonthlyReportCron } from "@/lib/reports/email-monthly";
import {
  accountDeleteRequestSchema,
  emailChangeSchema,
  passwordChangeSchema,
  profileUpdateSchema,
  reauthRequestSchema,
} from "@/lib/validation/phase10";

const mockAuthUser = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "user@example.test",
  email_confirmed_at: "2026-12-01T00:00:00Z",
};

const { mockServerPlan, mockFetchMetrics, mockOwnerCheck } = vi.hoisted(() => ({
  mockServerPlan: { current: "free" as "free" | "premium" },
  mockFetchMetrics: vi.fn(),
  mockOwnerCheck: vi.fn(),
}));

vi.mock("@/lib/api/auth", () => ({
  requireAuthenticatedApi: async () => ({
    errorResponse: null,
    user: mockAuthUser,
    supabase: {
      from: (table: string) => {
        if (table === "profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { plan: mockServerPlan.current },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "settings") {
          return {
            upsert: (payload: Record<string, unknown>) => ({
              select: () => ({
                single: async () => ({ data: payload, error: null }),
              }),
            }),
          };
        }
        return {};
      },
    },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: mockAuthUser },
      }),
    },
  }),
}));

vi.mock("@/lib/admin/owner", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/admin/owner")>("@/lib/admin/owner");
  return {
    ...actual,
    isOwnerUser: (...args: Parameters<typeof actual.isOwnerUser>) => {
      if (mockOwnerCheck.getMockImplementation()) {
        return mockOwnerCheck(...args);
      }
      return actual.isOwnerUser(...args);
    },
    fetchOwnerAdminMetrics: (...args: unknown[]) => mockFetchMetrics(...args),
  };
});

describe("Phase 10 — Plan flags, Owner Admin guards, Deletion Cron & Validation", () => {
  beforeEach(() => {
    mockServerPlan.current = "free";
    mockFetchMetrics.mockReset();
    mockOwnerCheck.mockReset();
  });

  it("gates ONLY scheduled monthly report email on plan flag ('free' vs 'premium')", async () => {
    expect(normalizeUserPlan(null)).toBe("free");
    expect(normalizeUserPlan("anything")).toBe("free");
    expect(normalizeUserPlan("premium")).toBe("premium");
    expect(canUseScheduledMonthlyReportEmail("free")).toBe(false);
    expect(canUseScheduledMonthlyReportEmail("premium")).toBe(true);

    const { PATCH } = await import("@/app/api/settings/route");

    // Free user blocked when attempting to turn on monthly_report_email_enabled
    const freeRes = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthly_report_email_enabled: true }),
      })
    );
    expect(freeRes.status).toBe(403);
    const freeBody = (await freeRes.json()) as { error?: string };
    expect(freeBody.error).toBe("plan_premium_required");

    // Free user can update normal settings freely
    const normalRes = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currency: "USD" }),
      })
    );
    expect(normalRes.status).toBe(200);

    // Grandfathered/premium user succeeds enabling monthly_report_email_enabled
    mockServerPlan.current = "premium";
    const premiumRes = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthly_report_email_enabled: true }),
      })
    );
    expect(premiumRes.status).toBe(200);
  });

  it("skips free-plan users cleanly in scheduled monthly report cron while sending to grandfathered premium users", async () => {
    const emailSender = vi
      .fn()
      .mockResolvedValue({ ok: true, statusCode: 200, id: "m1" });
    const fakeAdmin = {
      from: (table: string) => {
        if (table === "settings") {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  range: async () => ({
                    data: [
                      {
                        user_id: "u-free",
                        language: "en",
                        currency: "INR",
                        number_format: "auto",
                        timezone: "Asia/Kolkata",
                        week_start_day: "monday",
                        monthly_report_email_enabled: true,
                      },
                      {
                        user_id: "u-prem",
                        language: "en",
                        currency: "INR",
                        number_format: "auto",
                        timezone: "Asia/Kolkata",
                        week_start_day: "monday",
                        monthly_report_email_enabled: true,
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "profiles") {
          return {
            select: () => ({
              eq: (_col: string, id: string) => ({
                maybeSingle: async () => ({
                  data: {
                    email: `${id}@example.test`,
                    plan: id === "u-prem" ? "premium" : "free",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "monthly_report_dispatch_log") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null }),
                }),
              }),
            }),
            insert: async () => ({ error: null }),
          };
        }
        if (table === "notification_delivery_logs") {
          return { insert: async () => ({ error: null }) };
        }
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                gte: () => ({
                  lte: () => ({
                    order: async () => ({ data: [] }),
                  }),
                }),
              }),
              eq: () => Promise.resolve({ data: [] }),
            }),
          }),
        };
      },
    };

    // Mock simple chain for transactions/categories/budgets/goals used by buildStudioReport
    const originalFrom = fakeAdmin.from;
    fakeAdmin.from = (table: string) => {
      if (["categories", "budgets", "savings_goals", "transactions"].includes(table)) {
        const resObj = { data: [] };
        const chain: Record<string, unknown> = {
          then: (resolve: (v: unknown) => void) => resolve(resObj),
        };
        for (const m of ["select", "eq", "is", "gte", "lte", "order"]) {
          chain[m] = () => chain;
        }
        return chain as ReturnType<typeof originalFrom>;
      }
      return originalFrom(table);
    };

    // 2026-12-01 09:30 Asia/Kolkata = 2026-12-01T04:00:00Z
    const summary = await runMonthlyReportCron({
      admin: fakeAdmin as never,
      now: new Date("2026-12-01T04:00:00Z"),
      emailSender,
    });

    expect(summary.due).toBe(1);
    expect(summary.sent).toBe(1);
    expect(emailSender).toHaveBeenCalledTimes(1);
    expect(emailSender.mock.calls[0]![0].to).toBe("u-prem@example.test");
  });

  it("enforces owner verification and returns strictly aggregate counts with zero personal/financial fields", async () => {
    expect(
      isOwnerUser(
        { email: "owner@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" },
        "OWNER@EXAMPLE.COM"
      )
    ).toBe(true);
    expect(
      isOwnerUser(
        { email: "owner@example.com", email_confirmed_at: null },
        "owner@example.com"
      )
    ).toBe(false);
    expect(
      isOwnerUser(
        { email: "other@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" },
        "owner@example.com"
      )
    ).toBe(false);
    expect(
      isOwnerUser(
        { email: "owner@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" },
        ""
      )
    ).toBe(false);

    const normalized = normalizeAdminMetricsRow({
      total_users: 42,
      new_users_7d: 5,
      new_users_30d: 18,
      daily_active_users: 11,
      notifications_sent: 19,
      notifications_failed: 1,
      pending_deletions: 2,
    });
    expect(normalized.notificationSuccessRate).toBe(95);
    expect(Object.keys(normalized).sort()).toEqual([
      "dailyActiveUsers",
      "generatedAt",
      "newUsers30d",
      "newUsers7d",
      "notificationSuccessRate",
      "notificationsFailed",
      "notificationsSent",
      "pendingDeletions",
      "totalUsers",
    ]);

    const { GET } = await import("@/app/api/admin/metrics/route");

    // Non-owner receives 404
    mockOwnerCheck.mockReturnValue(false);
    const nonOwnerRes = await GET();
    expect(nonOwnerRes.status).toBe(404);
    expect(mockFetchMetrics).not.toHaveBeenCalled();

    // Verified owner receives aggregate counts ONLY
    mockOwnerCheck.mockReturnValue(true);
    mockFetchMetrics.mockResolvedValue(normalized);
    const ownerRes = await GET();
    expect(ownerRes.status).toBe(200);
    const ownerBody = (await ownerRes.json()) as { metrics: Record<string, unknown> };
    const serialized = JSON.stringify(ownerBody);
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("transactions");
    expect(serialized).not.toContain("categories");
    expect(ownerBody.metrics.totalUsers).toBe(42);
  });

  it("purges expired throwaway users across Storage + DB + Auth idempotently while leaving grace-window users untouched", async () => {
    const removedStorage: Array<{ bucket: string; paths: string[] }> = [];
    const deletedAuthUsers: string[] = [];
    const rpcCalls: string[] = [];
    const completionEmails: string[] = [];

    let throwawayStillExists = true;

    const fakeAdmin = {
      storage: {
        from: (bucket: string) => ({
          list: async (prefix: string) => {
            if (!throwawayStillExists || prefix !== "u-throw") return { data: [] };
            return {
              data: [
                { id: "obj-1", name: `file-${bucket}.dat`, metadata: { size: 100 } },
              ],
            };
          },
          remove: async (paths: string[]) => {
            removedStorage.push({ bucket, paths });
            return { error: null };
          },
        }),
      },
      from: (table: string) => {
        if (table === "profiles") {
          return {
            select: (cols?: string) => {
              if (cols === "user_id") {
                return {
                  not: () => ({
                    not: () => ({
                      lte: () => ({
                        order: () => ({
                          limit: async () => ({
                            data: throwawayStillExists ? [{ user_id: "u-throw" }] : [],
                            error: null,
                          }),
                        }),
                      }),
                    }),
                  }),
                };
              }
              return {
                eq: () => ({
                  maybeSingle: async () => ({
                    data: throwawayStillExists
                      ? {
                          email: "throw@example.test",
                          avatar_path: "u-throw/avatar.webp",
                        }
                      : null,
                  }),
                }),
              };
            },
          };
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null }),
              then: (res: (v: unknown) => void) => res({ data: [] }),
            }),
          }),
        };
      },
      rpc: async (fn: string, args: { p_target_user_id: string }) => {
        rpcCalls.push(`${fn}:${args.p_target_user_id}`);
        throwawayStillExists = false;
        return { error: null };
      },
      auth: {
        admin: {
          getUserById: async () => ({
            data: { user: { email: "throw@example.test" } },
          }),
          deleteUser: async (uid: string) => {
            deletedAuthUsers.push(uid);
            // Simulate second call returning 404 (already deleted) -> idempotent!
            if (deletedAuthUsers.length > 1) {
              return { error: { status: 404, message: "User not found" } };
            }
            return { error: null };
          },
        },
      },
    };

    const run1 = await runAccountDeletionsCron({
      admin: fakeAdmin as never,
      now: new Date("2026-12-14T10:00:00Z"),
      emailSender: async ({ to }) => {
        completionEmails.push(to);
        return true;
      },
    });
    expect(run1).toEqual({
      checked: 1,
      deleted: 1,
      skipped: 0,
      failed: 0,
      stoppedEarly: false,
    });
    expect(removedStorage.map((r) => r.bucket).sort()).toEqual([
      "avatars",
      "backups",
      "receipts",
    ]);
    expect(rpcCalls).toEqual(["purge_user_app_data:u-throw"]);
    expect(deletedAuthUsers).toEqual(["u-throw"]);
    expect(completionEmails).toEqual(["throw@example.test"]);

    // Calling purgeSingleUserAccount a second time must remain safe & idempotent
    const repeat = await purgeSingleUserAccount({
      admin: fakeAdmin as never,
      userId: "u-throw",
    });
    expect(repeat).toEqual({ ok: true });
  });

  it("validates re-authentication tokens and Phase 10 schemas cleanly", () => {
    const token = createReauthToken("user-1", "magiclink", 300);
    expect(isReauthTokenValid(token, "user-1")).toEqual({
      valid: true,
      method: "magiclink",
    });
    expect(isReauthTokenValid(token, "user-2").valid).toBe(false);
    expect(
      isRecentAuthSatisfied({
        userId: "user-1",
        lastSignInAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        reauthCookieValue: token,
      }).ok
    ).toBe(true);
    expect(
      isRecentAuthSatisfied({
        userId: "user-1",
        lastSignInAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        reauthCookieValue: null,
      }).ok
    ).toBe(false);

    expect(profileUpdateSchema.safeParse({ display_name: "Arun" }).success).toBe(true);
    expect(profileUpdateSchema.safeParse({ display_name: "  " }).success).toBe(false);
    expect(emailChangeSchema.safeParse({ newEmail: "bad" }).success).toBe(false);
    expect(
      passwordChangeSchema.safeParse({
        currentPassword: "old",
        newPassword: "weak",
        confirmPassword: "weak",
      }).success
    ).toBe(false);
    expect(
      accountDeleteRequestSchema.safeParse({ confirmation: "DELETE" }).success
    ).toBe(false);
    expect(
      accountDeleteRequestSchema.safeParse({ confirmation: "DELETE ACCOUNT" }).success
    ).toBe(true);
    expect(reauthRequestSchema.safeParse({ mode: "otp", code: "123456" }).success).toBe(
      true
    );
    expect(reauthRequestSchema.safeParse({ mode: "otp", code: "12" }).success).toBe(
      false
    );
  });
});
