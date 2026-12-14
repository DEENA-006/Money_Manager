import "fake-indexeddb/auto";
import zlib from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSecurityHeaders } from "@/lib/security/headers";
import { sanitizeRelativeRedirectPath } from "@/lib/validation/auth";
import { constantTimeSecretsMatch, isAuthorizedCronRequest } from "@/lib/api/cron";
import { createSignedToken, verifySignedToken } from "@/lib/security/pin";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { computeDueOccurrences } from "@/lib/recurring/schedule";
import { materializeDueRecurringRulesForUser } from "@/lib/recurring/processor";
import {
  buildExportReportSummary,
  generateExportPdfBuffer,
  generateStudioReportPdfBuffer,
} from "@/lib/export/reports";
import { buildStudioReport } from "@/lib/reports/reports";
import {
  getLocalDb,
  type LocalCategory,
  type LocalTransaction,
} from "@/lib/offline/db";
import { flushOutboxForUser, saveTransactionOfflineFirst } from "@/lib/offline/sync";

const { authState } = vi.hoisted(() => ({
  authState: {
    errorResponse: null as Response | null,
    user: { id: "11111111-1111-4111-8111-111111111111", email: "unit9a@example.test" },
    supabase: null as unknown,
  },
}));

vi.mock("@/lib/api/auth", () => ({
  requireAuthenticatedApi: vi.fn(async () => authState),
}));

import { GET as remindersCronGet } from "@/app/api/cron/reminders/route";
import { GET as recurringCronGet } from "@/app/api/cron/recurring/route";
import { GET as dueRemindersCronGet } from "@/app/api/cron/due-reminders/route";
import { GET as monthlyReportCronGet } from "@/app/api/cron/monthly-report/route";
import { GET as unusualAlertsCronGet } from "@/app/api/cron/unusual-alerts/route";
import { GET as weeklyBackupCronGet } from "@/app/api/cron/weekly-backup/route";
import { GET as accountDeletionsCronGet } from "@/app/api/cron/account-deletions/route";
import { POST as pinVerifyPost } from "@/app/api/security/pin/verify/route";
import { POST as testEmailPost } from "@/app/api/reports/test-email/route";
import { POST as importCommitPost } from "@/app/api/import/commit/route";
import { GET as backupExportGet } from "@/app/api/backup/export/route";
import { POST as importUndoPost } from "@/app/api/import/undo/[batchId]/route";
import { POST as telegramWebhookPost } from "@/app/api/telegram/webhook/route";
import { GET as shareTokenGet } from "@/app/api/reports/share/[token]/route";
import { POST as syncPost } from "@/app/api/sync/route";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORIGINAL_ENV = { ...process.env };

function extractDecodedPdfText(pdfBytes: Uint8Array | ArrayBuffer): string {
  const bytes = pdfBytes instanceof ArrayBuffer ? new Uint8Array(pdfBytes) : pdfBytes;
  const pdfLatin = Buffer.from(bytes).toString("latin1");
  const objects = new Map<string, string>();
  for (const m of pdfLatin.matchAll(/(\d+ \d+) obj\s*([\s\S]*?)endobj/g)) {
    objects.set(m[1]!, m[2]!);
  }

  const inflateStream = (body: string): string => {
    const s = body.match(/stream\r?\n([\s\S]*?)\r?\nendstream/);
    if (!s) return "";
    const raw = Buffer.from(s[1]!, "latin1");
    return /\/FlateDecode/.test(body)
      ? zlib.inflateSync(raw).toString("latin1")
      : raw.toString("latin1");
  };

  const parseCmap = (cmapText: string): Map<number, string> => {
    const map = new Map<number, string>();
    for (const blk of cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const pair of blk[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
        const code = Number.parseInt(pair[1]!, 16);
        const hex = pair[2]!;
        let out = "";
        for (let i = 0; i < hex.length; i += 4) {
          out += String.fromCodePoint(Number.parseInt(hex.slice(i, i + 4), 16));
        }
        map.set(code, out);
      }
    }
    for (const blk of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const rng of blk[1]!.matchAll(
        /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g
      )) {
        const s = Number.parseInt(rng[1]!, 16);
        const e = Number.parseInt(rng[2]!, 16);
        const dst = Number.parseInt(rng[3]!, 16);
        for (let c = s; c <= e; c++) {
          map.set(c, String.fromCodePoint(dst + (c - s)));
        }
      }
    }
    return map;
  };

  const fontToCmap = new Map<string, Map<number, string>>();
  for (const [, body] of objects) {
    for (const fm of body.matchAll(/\/(F\d+)\s+(\d+ \d+) R/g)) {
      const fontObj = objects.get(fm[2]!) ?? "";
      const uniRef = fontObj.match(/\/ToUnicode\s+(\d+ \d+) R/);
      if (uniRef) {
        fontToCmap.set(fm[1]!, parseCmap(inflateStream(objects.get(uniRef[1]!) ?? "")));
      }
    }
  }

  let decoded = "";
  for (const [, body] of objects) {
    if (!/stream\r?\n/.test(body) || /\/Length1/.test(body)) continue;
    const content = inflateStream(body);
    let activeFont = "F15";
    for (const tok of content.matchAll(
      /\/(F\d+)\s+[\d.]+\s+Tf|<([0-9a-fA-F]+)>\s*Tj|\[([^\]]+)\]\s*TJ/g
    )) {
      if (tok[1]) {
        activeFont = tok[1];
        continue;
      }
      const cmap = fontToCmap.get(activeFont);
      const hexChunks = tok[2]
        ? [tok[2]]
        : Array.from(tok[3]!.matchAll(/<([0-9a-fA-F]+)>/g), (h) => h[1]!);
      for (const h of hexChunks) {
        for (let i = 0; i < h.length; i += 4) {
          const gid = Number.parseInt(h.slice(i, i + 4), 16);
          decoded += cmap?.get(gid) ?? "";
        }
      }
      decoded += " ";
    }
  }
  return decoded;
}

describe("Phase 9A — Security Headers, Open-Redirect, Cron & Rate-Limit Hardening", () => {
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.restoreAllMocks();
  });

  it("emits hardened CSP, HSTS (prod), XFO, Referrer-Policy & allows microphone=(self) for Voice Entry", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo-proj.supabase.co";
    const prodHeaders = Object.fromEntries(
      buildSecurityHeaders({ isProduction: true }).map((h) => [h.key, h.value])
    );

    expect(prodHeaders["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(prodHeaders["Content-Security-Policy"]).toContain(
      "https://demo-proj.supabase.co"
    );
    expect(prodHeaders["Content-Security-Policy"]).toContain(
      "wss://demo-proj.supabase.co"
    );
    expect(prodHeaders["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(prodHeaders["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(prodHeaders["Content-Security-Policy"]).not.toContain("'unsafe-eval'");
    expect(prodHeaders["Content-Security-Policy"]).not.toContain(
      "upgrade-insecure-requests"
    );
    expect(prodHeaders["Strict-Transport-Security"]).toContain("max-age=31536000");
    expect(prodHeaders["X-Content-Type-Options"]).toBe("nosniff");
    expect(prodHeaders["X-Frame-Options"]).toBe("DENY");
    expect(prodHeaders["Permissions-Policy"]).toContain("microphone=(self)");
    expect(prodHeaders["Permissions-Policy"]).toContain("camera=()");
  });

  it("blocks open-redirect payloads via sanitizeRelativeRedirectPath while keeping valid app paths", () => {
    expect(sanitizeRelativeRedirectPath("/reports?tab=month#top")).toBe(
      "/reports?tab=month#top"
    );
    expect(sanitizeRelativeRedirectPath("https://evil.example/phish")).toBe("/");
    expect(sanitizeRelativeRedirectPath("//evil.example")).toBe("/");
    expect(sanitizeRelativeRedirectPath("/\\evil.example")).toBe("/");
    expect(sanitizeRelativeRedirectPath("javascript:alert(1)")).toBe("/");
    expect(sanitizeRelativeRedirectPath("  ")).toBe("/");
    expect(sanitizeRelativeRedirectPath(null, "/today")).toBe("/today");
  });

  it("refuses NEXT_PUBLIC_SUPABASE_ANON_KEY or hardcoded literal fallback for App Lock cookie signing", () => {
    delete process.env.APP_LOCK_COOKIE_SECRET;
    delete process.env.CRON_SECRET;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public-anon-should-never-sign";
    vi.stubEnv("NODE_ENV", "production");

    expect(() => createSignedToken("sub:123")).toThrow(/secret is not configured/i);

    process.env.APP_LOCK_COOKIE_SECRET = "dedicated-test-secret-0123456789";
    const signed = createSignedToken("sub:123");
    expect(verifySignedToken(signed)).toBe("sub:123");
    vi.unstubAllEnvs();
  });

  it("enforces constant-time CRON_SECRET authorization on all 7 cron endpoints", async () => {
    process.env.CRON_SECRET = "super-secret-cron-token-9a";

    expect(constantTimeSecretsMatch("", "super-secret-cron-token-9a")).toBe(false);
    expect(constantTimeSecretsMatch("super-secret", "super-secret-cron-token-9a")).toBe(
      false
    );
    expect(
      constantTimeSecretsMatch(
        "super-secret-cron-token-9b",
        "super-secret-cron-token-9a"
      )
    ).toBe(false);
    expect(
      constantTimeSecretsMatch(
        "super-secret-cron-token-9a",
        "super-secret-cron-token-9a"
      )
    ).toBe(true);

    expect(
      isAuthorizedCronRequest(
        new Request("https://app.test/api/cron/reminders", {
          headers: { authorization: "Bearer super-secret-cron-token-9a" },
        })
      )
    ).toBe(true);
    expect(
      isAuthorizedCronRequest(
        new Request("https://app.test/api/cron/reminders", {
          headers: { authorization: "Bearer super-secret-cron-token-9x" },
        })
      )
    ).toBe(false);

    const cronHandlers = [
      ["reminders", remindersCronGet],
      ["recurring", recurringCronGet],
      ["due-reminders", dueRemindersCronGet],
      ["monthly-report", monthlyReportCronGet],
      ["unusual-alerts", unusualAlertsCronGet],
      ["weekly-backup", weeklyBackupCronGet],
      ["account-deletions", accountDeletionsCronGet],
    ] as const;

    for (const [name, handler] of cronHandlers) {
      const noHeader = await handler(
        new Request(`http://localhost:3000/api/cron/${name}`)
      );
      expect(noHeader.status, `${name} missing secret`).toBe(401);

      const badSecret = await handler(
        new Request(`http://localhost:3000/api/cron/${name}`, {
          headers: { authorization: "Bearer wrong-length" },
        })
      );
      expect(badSecret.status, `${name} bad secret`).toBe(401);
    }

    // Telegram webhook & invalid share token fail closed
    process.env.ENABLE_TELEGRAM_REMINDERS = "true";
    process.env.TELEGRAM_WEBHOOK_SECRET = "tg-webhook-secret-9a";
    const badTg = await telegramWebhookPost(
      new Request("http://localhost:3000/api/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "wrong",
        },
        body: "{}",
      })
    );
    expect(badTg.status).toBe(401);

    const badShare = await shareTokenGet(
      new Request("http://localhost:3000/api/reports/share/tampered.token"),
      { params: Promise.resolve({ token: "tampered.token" }) }
    );
    expect(badShare.status).toBe(404);
  });

  it("enforces 429 rate_limited on sensitive endpoints & validates /api/import/undo/[batchId]", async () => {
    const rateLimitedSupabase = {
      rpc: vi.fn(async () => ({ data: false, error: null })),
    };
    authState.errorResponse = null;
    authState.supabase = rateLimitedSupabase;

    const pinRes = await pinVerifyPost(
      new Request("http://localhost:3000/api/security/pin/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: "1234" }),
      })
    );
    expect(pinRes.status).toBe(429);

    const testEmailRes = await testEmailPost();
    expect(testEmailRes.status).toBe(429);

    const importCommitRes = await importCommitPost(
      new Request("http://localhost:3000/api/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: [] }),
      })
    );
    expect(importCommitRes.status).toBe(429);

    const exportRes = await backupExportGet(
      new Request("http://localhost:3000/api/backup/export?format=json")
    );
    expect(exportRes.status).toBe(429);

    const batchId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const undoRateRes = await importUndoPost(
      new Request(`http://localhost:3000/api/import/undo/${batchId}`, {
        method: "POST",
      }),
      { params: Promise.resolve({ batchId }) }
    );
    expect(undoRateRes.status).toBe(429);

    // Import undo lifecycle: 400 invalid UUID, 409 already undone, 410 expired, 200 success
    let currentBatch: Record<string, unknown> | null = {
      id: batchId,
      user_id: USER_ID,
      undone_at: null,
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    };
    let updatedTxCount = 0;

    const undoSupabase = {
      rpc: vi.fn(async () => ({ data: true, error: null })),
      from: vi.fn((table: string) => {
        if (table === "import_batches") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: currentBatch, error: null }),
                }),
              }),
            }),
            update: (patch: Record<string, unknown>) => ({
              eq: () => ({
                eq: async () => {
                  if (currentBatch) {
                    currentBatch = { ...currentBatch, ...patch };
                  }
                  return { error: null };
                },
              }),
            }),
          };
        }
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  select: async () => {
                    updatedTxCount = 2;
                    return { data: [{ id: "tx1" }, { id: "tx2" }], error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }),
    };
    authState.supabase = undoSupabase;

    const badUuidRes = await importUndoPost(
      new Request("http://localhost:3000/api/import/undo/not-a-uuid", {
        method: "POST",
      }),
      { params: Promise.resolve({ batchId: "not-a-uuid" }) }
    );
    expect(badUuidRes.status).toBe(400);

    const okUndo = await importUndoPost(
      new Request(`http://localhost:3000/api/import/undo/${batchId}`, {
        method: "POST",
      }),
      { params: Promise.resolve({ batchId }) }
    );
    expect(okUndo.status).toBe(200);
    expect((await okUndo.json()).undoneCount).toBe(2);
    expect(updatedTxCount).toBe(2);

    const dupUndo = await importUndoPost(
      new Request(`http://localhost:3000/api/import/undo/${batchId}`, {
        method: "POST",
      }),
      { params: Promise.resolve({ batchId }) }
    );
    expect(dupUndo.status).toBe(409);

    currentBatch = {
      id: batchId,
      user_id: USER_ID,
      undone_at: null,
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    };
    const expiredUndo = await importUndoPost(
      new Request(`http://localhost:3000/api/import/undo/${batchId}`, {
        method: "POST",
      }),
      { params: Promise.resolve({ batchId }) }
    );
    expect(expiredUndo.status).toBe(410);
  });
});

describe("Phase 9A — Recurring Month-End & Idempotency, Timezones, Offline Sync", () => {
  beforeEach(async () => {
    const db = getLocalDb();
    await db.transactions.clear();
    await db.outbox.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("handles month-end recurring day=31 across leap/non-leap Feb & stays idempotent across runs", async () => {
    const leapDue = computeDueOccurrences(
      {
        frequency: "monthly",
        day_of_month: 31,
        start_date: "2028-01-31",
        end_date: null,
        last_generated_date: "2028-01-31",
        is_paused: false,
      },
      "2028-03-01"
    );
    expect(leapDue.dueDates).toEqual(["2028-02-29"]);

    const insertedTxDates = new Set<string>();
    const rule = {
      id: "rule-1",
      user_id: USER_ID,
      household_id: null,
      type: "expense",
      amount: "1500.00",
      currency: "INR",
      category_id: null,
      item: "Internet",
      note: null,
      need_want: "need",
      is_private: false,
      frequency: "monthly",
      day_of_month: 10,
      start_date: "2026-12-10",
      end_date: null,
      next_run_date: "2026-12-10" as string | null,
      last_generated_date: null as string | null,
      is_paused: false,
    };

    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "recurring_rules") {
          return {
            select: () => ({
              eq: () => ({
                eq: async () => ({ data: [rule], error: null }),
              }),
            }),
            update: (patch: {
              last_generated_date?: string;
              next_run_date?: string | null;
            }) => ({
              eq: () => ({
                eq: async () => {
                  if (patch.last_generated_date !== undefined) {
                    rule.last_generated_date = patch.last_generated_date;
                  }
                  if (patch.next_run_date !== undefined) {
                    rule.next_run_date = patch.next_run_date;
                  }
                  return { error: null };
                },
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              in: async () => ({
                data: [...insertedTxDates].map((d) => ({ tx_date: d })),
                error: null,
              }),
            }),
          }),
          insert: async (row: { tx_date: string }) => {
            insertedTxDates.add(row.tx_date);
            return { error: null };
          },
        };
      }),
    };

    const run1 = await materializeDueRecurringRulesForUser(
      mockSupabase as never,
      USER_ID,
      "Asia/Kolkata",
      new Date("2026-12-12T10:00:00Z")
    );
    const run2 = await materializeDueRecurringRulesForUser(
      mockSupabase as never,
      USER_ID,
      "Asia/Kolkata",
      new Date("2026-12-12T11:00:00Z")
    );
    expect(run1.createdCount).toBe(1);
    expect(run2.createdCount).toBe(0);
    expect([...insertedTxDates]).toEqual(["2026-12-10"]);
  });

  it("maps UTC timestamps across timezone midnight boundaries deterministically", () => {
    const instant = new Date("2026-12-14T18:35:00.000Z"); // 00:05 IST on Dec 15
    expect(getLocalDateKeyInTimezone(instant, "Asia/Kolkata")).toBe("2026-12-15");
    expect(getLocalDateKeyInTimezone(instant, "UTC")).toBe("2026-12-14");
    expect(getLocalDateKeyInTimezone(instant, "America/Los_Angeles")).toBe(
      "2026-12-14"
    );

    const pacificMidnight = new Date("2026-12-15T07:59:59.000Z"); // 23:59:59 PST Dec 14
    expect(getLocalDateKeyInTimezone(pacificMidnight, "America/Los_Angeles")).toBe(
      "2026-12-14"
    );
    expect(getLocalDateKeyInTimezone(pacificMidnight, "UTC")).toBe("2026-12-15");
  });

  it("queues offline entries in Dexie, blocks local duplicates, and syncs idempotently without duplicates", async () => {
    vi.stubGlobal("navigator", { onLine: false });

    const saved = await saveTransactionOfflineFirst({
      user_id: USER_ID,
      type: "expense",
      amount: "240.00",
      currency: "INR",
      item: "Coffee",
      tx_date: "2026-12-14",
      timezone: "Asia/Kolkata",
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error("expected save ok");
    expect(saved.queuedOffline).toBe(true);

    // Same-day duplicate blocked without confirm_duplicate
    const dup = await saveTransactionOfflineFirst({
      user_id: USER_ID,
      type: "expense",
      amount: "240.00",
      currency: "INR",
      item: "Coffee",
      tx_date: "2026-12-14",
      timezone: "Asia/Kolkata",
    });
    expect(dup.ok).toBe(false);
    if (dup.ok || !("duplicate" in dup)) throw new Error("expected duplicate warning");

    const serverByClientTxId = new Map<string, Record<string, unknown>>();
    authState.errorResponse = null;
    authState.supabase = {
      from: vi.fn((table: string) => {
        if (table === "settings") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { currency: "INR", timezone: "Asia/Kolkata" },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: (_col: string, cid: string) => ({
                maybeSingle: async () => ({
                  data: serverByClientTxId.get(cid) ?? null,
                  error: null,
                }),
              }),
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => {
                    const prev = [...serverByClientTxId.values()][0] ?? {};
                    const next = { ...prev, ...patch };
                    serverByClientTxId.set(String(next.client_tx_id), next);
                    return { data: next, error: null };
                  },
                }),
              }),
            }),
          }),
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                serverByClientTxId.set(String(row.client_tx_id), row);
                return { data: row, error: null };
              },
            }),
          }),
        };
      }),
    };

    const queuedOutboxSnapshot = await getLocalDb()
      .outbox.where("user_id")
      .equals(USER_ID)
      .toArray();
    expect(queuedOutboxSnapshot).toHaveLength(1);

    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).includes("/api/sync")) {
          return syncPost(
            new Request("http://localhost:3000/api/sync", {
              method: "POST",
              headers: init?.headers,
              body: init?.body,
            })
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    const flushed = await flushOutboxForUser(USER_ID);
    expect(flushed).toEqual({ status: "synced", pendingCount: 0 });
    expect(serverByClientTxId.size).toBe(1);

    // Replaying exact same sync payload is completely idempotent (still 1 server row)
    const op0 = queuedOutboxSnapshot[0]!;
    const replayRes = await syncPost(
      new Request("http://localhost:3000/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operations: [
            {
              seq: op0.seq,
              entity: op0.entity,
              op: op0.op,
              record_id: op0.record_id,
              client_tx_id: op0.client_tx_id,
              client_updated_at: op0.client_updated_at,
              payload: op0.payload,
            },
          ],
        }),
      })
    );
    expect(replayRes.status).toBe(200);
    expect(serverByClientTxId.size).toBe(1);
  });
});

describe("Phase 9A — Unicode PDF Font Embedding (Rupee ₹, USD $, GBP £, Tamil & Hindi)", () => {
  const makeFixture = (currency: "INR" | "USD" | "GBP", labels: [string, string]) => {
    const categories: LocalCategory[] = [
      {
        id: "c-inc",
        user_id: USER_ID,
        household_id: null,
        system_key: "salary_income",
        name: "Salary",
        is_custom_name: false,
        icon: "wallet",
        type: "income",
        is_hidden: false,
        sort_order: 1,
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "c-food",
        user_id: USER_ID,
        household_id: null,
        system_key: "food",
        name: labels[0],
        is_custom_name: false,
        icon: "utensils",
        type: "expense",
        is_hidden: false,
        sort_order: 2,
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];
    const transactions: LocalTransaction[] = [
      {
        id: "tx-1",
        user_id: USER_ID,
        household_id: null,
        category_id: "c-inc",
        type: "income",
        amount: "12500.00",
        currency,
        item: "Payroll",
        note: null,
        tx_date: "2026-12-01",
        tx_at: "2026-12-01T10:00:00Z",
        need_want: null,
        is_private: false,
        source: "manual",
        client_tx_id: "tx-1",
        recurring_rule_id: null,
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:00:00Z",
        deleted_at: null,
      },
      {
        id: "tx-2",
        user_id: USER_ID,
        household_id: null,
        category_id: "c-food",
        type: "expense",
        amount: "450.25",
        currency,
        item: labels[1],
        note: null,
        tx_date: "2026-12-05",
        tx_at: "2026-12-05T10:00:00Z",
        need_want: "need",
        is_private: false,
        source: "manual",
        client_tx_id: "tx-2",
        recurring_rule_id: null,
        created_at: "2026-12-05T10:00:00Z",
        updated_at: "2026-12-05T10:00:00Z",
        deleted_at: null,
      },
    ];
    return { categories, transactions };
  };

  it("embeds NotoSans Unicode font cleanly for INR (₹), USD ($), and GBP (£) with zero 'INR ' replacement", async () => {
    for (const [currency, sym, fmtMode] of [
      ["INR", "₹", "indian"],
      ["USD", "$", "standard"],
      ["GBP", "£", "standard"],
    ] as const) {
      const { categories, transactions } = makeFixture(currency, ["Food", "Lunch"]);
      const summary = buildExportReportSummary({
        transactions,
        categories,
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        currency,
        locale: "en",
      });
      const exportPdf = await generateExportPdfBuffer({
        report: summary,
        categories,
        currency,
        numberFormat: fmtMode,
        locale: "en",
        uncategorizedLabel: "Others",
      });
      expect(exportPdf.byteLength).toBeGreaterThan(2000);
      expect(exportPdf.byteLength).toBeLessThan(250_000);

      const exportLatin = Buffer.from(exportPdf).toString("latin1");
      expect(exportLatin).toContain("/BaseFont /NotoSans");
      const exportText = extractDecodedPdfText(exportPdf);
      expect(exportText).not.toContain("INR ");
      expect(exportText).toContain(`${sym}12,500`);
      expect(exportText).toContain(`${sym}450.25`);
      expect(exportText).toContain(`${sym}12,049.75`);

      const studio = buildStudioReport({
        transactions,
        categories,
        viewerUserId: USER_ID,
        filters: {
          tab: "month",
          dateFrom: "2026-12-01",
          dateTo: "2026-12-31",
          categoryIds: [],
          needWant: "all",
          memberId: "all",
          txType: "all",
        },
        currency,
        locale: "en",
      });
      const studioPdf = await generateStudioReportPdfBuffer({
        report: studio,
        currency,
        numberFormat: fmtMode,
        locale: "en",
        title: `Monthly Statement (${sym})`,
      });
      expect(studioPdf.byteLength).toBeLessThan(250_000);
      const studioText = extractDecodedPdfText(studioPdf);
      expect(studioText).not.toMatch(/\b(INR|USD|GBP)\s+[\d,]+/);
      expect(studioText).toContain(`${sym}12,500`);
      expect(studioText).toContain(`${sym}450.25`);
    }
  });

  it("embeds NotoSansTamil & NotoSansDevanagari cleanly when Tamil or Hindi labels appear", async () => {
    const taFix = makeFixture("INR", ["உணவு", "காலை உணவு"]);
    const taReport = buildExportReportSummary({
      transactions: taFix.transactions,
      categories: taFix.categories,
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      currency: "INR",
      locale: "ta",
    });
    const taPdf = await generateExportPdfBuffer({
      report: taReport,
      categories: taFix.categories,
      currency: "INR",
      numberFormat: "indian",
      locale: "ta",
      uncategorizedLabel: "மற்றவை",
    });
    expect(taPdf.byteLength).toBeLessThan(250_000);
    expect(Buffer.from(taPdf).toString("latin1")).toContain("/BaseFont /NotoSansTamil");
    const taDecoded = extractDecodedPdfText(taPdf);
    expect(taDecoded).toContain("காலை உணவு");
    expect(taDecoded).toContain("₹450.25");

    const hiFix = makeFixture("INR", ["भोजन", "किराना चाय"]);
    const hiReport = buildExportReportSummary({
      transactions: hiFix.transactions,
      categories: hiFix.categories,
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      currency: "INR",
      locale: "hi",
    });
    const hiPdf = await generateExportPdfBuffer({
      report: hiReport,
      categories: hiFix.categories,
      currency: "INR",
      numberFormat: "indian",
      locale: "hi",
      uncategorizedLabel: "अन्य",
    });
    expect(hiPdf.byteLength).toBeLessThan(250_000);
    expect(Buffer.from(hiPdf).toString("latin1")).toContain(
      "/BaseFont /NotoSansDevanagari"
    );
    const hiDecoded = extractDecodedPdfText(hiPdf);
    expect(hiDecoded).toContain("किराना चाय");
    expect(hiDecoded).toContain("₹450.25");
  });
});
