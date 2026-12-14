import { beforeEach, describe, expect, it, vi } from "vitest";
import zlib from "node:zlib";
import type { LocalCategory, LocalDailyLog, LocalTransaction } from "@/lib/offline/db";
import {
  computePeriodTotals,
  filterTransactionsByMember,
} from "@/lib/dashboard/aggregations";
import {
  buildCalendarHeatmapMonth,
  buildReportCacheKey,
  buildStudioReport,
  getCachedStudioReport,
  invalidateReportCache,
  setCachedStudioReport,
} from "@/lib/reports/reports";
import {
  generateStudioReportExcelBuffer,
  generateStudioReportPdfBuffer,
} from "@/lib/export/reports";
import {
  createSignedShareToken,
  hashShareToken,
  verifySignedShareToken,
} from "@/lib/reports/share";
import {
  isMonthlyReportWindowDue,
  runMonthlyReportCron,
  sendMonthlyReportForUser,
} from "@/lib/reports/email-monthly";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const MEMBER_ID = "22222222-2222-4222-8222-222222222222";
const HOUSEHOLD_ID = "33333333-3333-4333-8333-333333333333";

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
  {
    id: "cat-travel",
    user_id: USER_ID,
    household_id: null,
    system_key: "travel",
    name: "Travel",
    is_custom_name: false,
    icon: "car",
    type: "expense",
    is_hidden: false,
    sort_order: 2,
    updated_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "cat-salary",
    user_id: USER_ID,
    household_id: null,
    system_key: "salary",
    name: "Salary",
    is_custom_name: false,
    icon: "briefcase",
    type: "income",
    is_hidden: false,
    sort_order: 3,
    updated_at: "2026-12-01T00:00:00Z",
  },
];

const TRANSACTIONS: LocalTransaction[] = [
  {
    id: "tx-1",
    user_id: USER_ID,
    household_id: HOUSEHOLD_ID,
    category_id: "cat-salary",
    type: "income",
    amount: "50000.00",
    currency: "INR",
    item: "Monthly salary",
    note: null,
    tx_date: "2026-12-01",
    tx_at: "2026-12-01T09:00:00Z",
    need_want: null,
    is_private: false,
    source: "manual",
    client_tx_id: "tx-1",
    recurring_rule_id: null,
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-01T09:00:00Z",
    deleted_at: null,
  },
  {
    id: "tx-2",
    user_id: USER_ID,
    household_id: HOUSEHOLD_ID,
    category_id: "cat-food",
    type: "expense",
    amount: "1200.50",
    currency: "INR",
    item: "Groceries",
    note: null,
    tx_date: "2026-12-08",
    tx_at: "2026-12-08T10:00:00Z",
    need_want: "need",
    is_private: false,
    source: "manual",
    client_tx_id: "tx-2",
    recurring_rule_id: null,
    created_at: "2026-12-08T10:00:00Z",
    updated_at: "2026-12-08T10:00:00Z",
    deleted_at: null,
  },
  {
    id: "tx-3",
    user_id: USER_ID,
    household_id: HOUSEHOLD_ID,
    category_id: "cat-travel",
    type: "expense",
    amount: "450.00",
    currency: "INR",
    item: "Cab",
    note: null,
    tx_date: "2026-12-08",
    tx_at: "2026-12-08T14:00:00Z",
    need_want: "want",
    is_private: false,
    source: "manual",
    client_tx_id: "tx-3",
    recurring_rule_id: null,
    created_at: "2026-12-08T14:00:00Z",
    updated_at: "2026-12-08T14:00:00Z",
    deleted_at: null,
  },
  {
    id: "tx-4",
    user_id: MEMBER_ID,
    household_id: HOUSEHOLD_ID,
    category_id: "cat-food",
    type: "expense",
    amount: "300.00",
    currency: "INR",
    item: "Shared dinner",
    note: null,
    tx_date: "2026-12-08",
    tx_at: "2026-12-08T19:00:00Z",
    need_want: "want",
    is_private: false,
    source: "manual",
    client_tx_id: "tx-4",
    recurring_rule_id: null,
    created_at: "2026-12-08T19:00:00Z",
    updated_at: "2026-12-08T19:00:00Z",
    deleted_at: null,
  },
  {
    id: "tx-5-secret",
    user_id: MEMBER_ID,
    household_id: HOUSEHOLD_ID,
    category_id: "cat-travel",
    type: "expense",
    amount: "9999.00",
    currency: "INR",
    item: "Co-member private purchase",
    note: null,
    tx_date: "2026-12-08",
    tx_at: "2026-12-08T20:00:00Z",
    need_want: "want",
    is_private: true,
    source: "manual",
    client_tx_id: "tx-5",
    recurring_rule_id: null,
    created_at: "2026-12-08T20:00:00Z",
    updated_at: "2026-12-08T20:00:00Z",
    deleted_at: null,
  },
  {
    id: "tx-6-goal",
    user_id: USER_ID,
    household_id: HOUSEHOLD_ID,
    category_id: null,
    type: "goal_transfer",
    amount: "5000.00",
    currency: "INR",
    item: "Emergency fund",
    note: null,
    tx_date: "2026-12-05",
    tx_at: "2026-12-05T12:00:00Z",
    need_want: null,
    is_private: false,
    source: "manual",
    client_tx_id: "tx-6",
    recurring_rule_id: null,
    created_at: "2026-12-05T12:00:00Z",
    updated_at: "2026-12-05T12:00:00Z",
    deleted_at: null,
  },
  {
    id: "tx-7-nov",
    user_id: USER_ID,
    household_id: HOUSEHOLD_ID,
    category_id: "cat-food",
    type: "expense",
    amount: "900.00",
    currency: "INR",
    item: "November groceries",
    note: null,
    tx_date: "2026-11-15",
    tx_at: "2026-11-15T12:00:00Z",
    need_want: "need",
    is_private: false,
    source: "manual",
    client_tx_id: "tx-7",
    recurring_rule_id: null,
    created_at: "2026-11-15T12:00:00Z",
    updated_at: "2026-11-15T12:00:00Z",
    deleted_at: null,
  },
];

describe("Phase 8 — Reports Studio Math Parity & Privacy", () => {
  beforeEach(() => {
    invalidateReportCache();
  });

  it("matches Dashboard / Today / History / Analytics totals exactly for Day, Week, Month & Member filters without co-member private entries", () => {
    for (const memberFilter of ["all", "me", MEMBER_ID] as const) {
      const scoped = filterTransactionsByMember(TRANSACTIONS, {
        viewerUserId: USER_ID,
        memberFilter,
      });

      const dashMonthTotals = computePeriodTotals({
        transactions: scoped,
        currency: "INR",
        filter: { startDate: "2026-12-01", endDate: "2026-12-31" },
      });

      const report = buildStudioReport({
        transactions: TRANSACTIONS,
        categories: CATEGORIES,
        viewerUserId: USER_ID,
        filters: {
          tab: "month",
          dateFrom: "2026-12-01",
          dateTo: "2026-12-31",
          categoryIds: [],
          needWant: "all",
          memberId: memberFilter,
          txType: "all",
        },
        currency: "INR",
      });

      expect(report.totals.incomeDecimal).toBe(dashMonthTotals.income);
      expect(report.totals.expenseDecimal).toBe(dashMonthTotals.expense);
      expect(report.totals.balanceDecimal).toBe(dashMonthTotals.net);
      expect(report.totals.count).toBe(dashMonthTotals.count);
      // Co-member secret tx (9999.00) must NEVER appear
      expect(report.topExpenses.some((e) => e.id === "tx-5-secret")).toBe(false);
    }

    // Specifically verify December totals (50000 in, 1200.50 + 450 + 300 = 1950.50 out)
    const fullMonth = buildStudioReport({
      transactions: TRANSACTIONS,
      categories: CATEGORIES,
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
      currency: "INR",
    });

    expect(fullMonth.totals.incomeDecimal).toBe("50000.00");
    expect(fullMonth.totals.expenseDecimal).toBe("1950.50");
    expect(fullMonth.totals.goalTransfersDecimal).toBe("5000.00");
    expect(fullMonth.totals.balanceDecimal).toBe("48049.50");
    // Pivot totals across 6 months include Nov (900) + Dec (1950.50) = 2850.50
    expect(fullMonth.pivotColumnTotalsDecimal["2026-11"]).toBe("900.00");
    expect(fullMonth.pivotColumnTotalsDecimal["2026-12"]).toBe("1950.50");
    expect(fullMonth.pivotGrandTotalDecimal).toBe("2850.50");
  });

  it("caches and invalidates report summaries when transactions change", () => {
    const filters = {
      tab: "month" as const,
      dateFrom: "2026-12-01",
      dateTo: "2026-12-31",
      categoryIds: [],
      needWant: "all" as const,
      memberId: "all" as const,
      txType: "all" as const,
    };
    const key = buildReportCacheKey(USER_ID, filters, "en", "INR");
    const built = buildStudioReport({
      transactions: TRANSACTIONS,
      categories: CATEGORIES,
      viewerUserId: USER_ID,
      filters,
      currency: "INR",
    });

    setCachedStudioReport(key, built);
    expect(getCachedStudioReport(key)?.totals.expenseDecimal).toBe("1950.50");

    invalidateReportCache(USER_ID);
    expect(getCachedStudioReport(key)).toBeNull();
  });

  it("builds Excel & PDF export buffers whose figures match on-screen totals", async () => {
    const report = buildStudioReport({
      transactions: TRANSACTIONS,
      categories: CATEGORIES,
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
      currency: "INR",
      locale: "en",
    });

    const xlsxBuf = await generateStudioReportExcelBuffer({
      report,
      categories: CATEGORIES,
      currency: "INR",
      numberFormat: "standard",
      locale: "en",
      uncategorizedLabel: "Other",
    });
    expect(xlsxBuf.byteLength).toBeGreaterThan(2000);

    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf);
    const summarySheet = wb.getWorksheet("Report Summary");
    expect(summarySheet).toBeDefined();
    const sheetValues = summarySheet!.getSheetValues();
    const serialized = JSON.stringify(sheetValues);
    expect(serialized).toContain("50000");
    expect(serialized).toContain("1950.5");
    expect(serialized).toContain("48049.5");

    const pdfBuf = await generateStudioReportPdfBuffer({
      report,
      currency: "INR",
      numberFormat: "standard",
      locale: "en",
      title: "December Report",
    });
    expect(pdfBuf.byteLength).toBeGreaterThan(2000);
    expect(pdfBuf.byteLength).toBeLessThan(250_000);
    const pdfLatin = Buffer.from(pdfBuf).toString("latin1");
    expect(pdfLatin.startsWith("%PDF-")).toBe(true);
    expect(pdfLatin).toContain("/BaseFont /NotoSans");

    // Decompress FlateDecode streams & resolve ToUnicode CMap glyphs to verify Unicode ₹ & totals
    const objects = new Map<string, string>();
    const objRe = /(\d+ \d+) obj\s*([\s\S]*?)endobj/g;
    for (const m of pdfLatin.matchAll(objRe)) {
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
          fontToCmap.set(
            fm[1]!,
            parseCmap(inflateStream(objects.get(uniRef[1]!) ?? ""))
          );
        }
      }
    }
    let decodedPdfText = "";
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
            decodedPdfText += cmap?.get(gid) ?? "";
          }
        }
        decodedPdfText += " ";
      }
    }
    expect(decodedPdfText).not.toContain("INR ");
    expect(decodedPdfText).toContain("₹50,000");
    expect(decodedPdfText).toContain("₹1,950.50");
    expect(decodedPdfText).toContain("₹48,049.50");
  });

  it("computes calendar heatmap levels and no-spending catch-up status accurately", () => {
    const logs: LocalDailyLog[] = [
      {
        id: `${USER_ID}:2026-12-07`,
        user_id: USER_ID,
        log_date: "2026-12-07",
        status: "no_spending",
        updated_at: "2026-12-07T18:00:00Z",
      },
    ];
    const map = buildCalendarHeatmapMonth({
      year: 2026,
      month: 12,
      todayDate: "2026-12-09",
      transactions: TRANSACTIONS,
      dailyLogs: logs,
      viewerUserId: USER_ID,
      currency: "INR",
    });

    const dec8 = map.days.find((d) => d.date === "2026-12-08");
    const dec7 = map.days.find((d) => d.date === "2026-12-07");
    const dec6 = map.days.find((d) => d.date === "2026-12-06");

    expect(dec8?.totalOutDecimal).toBe("1950.50");
    expect(dec8?.heatLevel).toBe(4);
    expect(dec7?.status).toBe("no_spending");
    expect(dec6?.status).toBe("missed");
  });

  it("creates, verifies and hashes temporary 24h signed report share tokens", () => {
    const { rawToken, tokenHash, expiresAtIso } = createSignedShareToken();
    expect(verifySignedShareToken(rawToken)).toBe(true);
    expect(verifySignedShareToken(`${rawToken}tampered`)).toBe(false);
    expect(hashShareToken(rawToken)).toBe(tokenHash);
    const diffHours = (new Date(expiresAtIso).getTime() - Date.now()) / 3600_000;
    expect(diffHours).toBeGreaterThan(23.9);
    expect(diffHours).toBeLessThanOrEqual(24.01);
  });

  it("triggers scheduled monthly PDF emails strictly at local 1st 09:00-09:59 and prevents duplicate sends", async () => {
    // 2026-12-01 03:45 UTC == 2026-12-01 09:15 IST (Asia/Kolkata, +05:30)
    const istNineFifteenUtc = new Date("2026-12-01T03:45:00Z");
    const istWin = isMonthlyReportWindowDue(istNineFifteenUtc, "Asia/Kolkata");
    expect(istWin.due).toBe(true);
    expect(istWin.localDate).toBe("2026-12-01");
    expect(istWin.previousMonthKey).toBe("2026-11");

    // Same UTC time in America/New_York (-05:00) is Nov 30 22:45 -> not due!
    const nyWin = isMonthlyReportWindowDue(istNineFifteenUtc, "America/New_York");
    expect(nyWin.due).toBe(false);

    // Mock Supabase + Resend sender to verify Tamil localization + exact PDF attachment + no duplicates
    const dispatchLog = new Set<string>();
    const sentEmails: Array<{
      to: string;
      subject: string;
      html: string;
      pdfFilename: string;
      pdfBase64: string;
    }> = [];

    const makeQueryChain = (table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        gte: () => chain,
        lte: () => chain,
        order: () => chain,
        range: () =>
          Promise.resolve({
            data:
              table === "settings"
                ? [
                    {
                      user_id: USER_ID,
                      language: "ta",
                      currency: "INR",
                      number_format: "indian",
                      timezone: "Asia/Kolkata",
                      week_start_day: "monday",
                      monthly_report_email_enabled: true,
                    },
                  ]
                : [],
            error: null,
          }),
        maybeSingle: () => {
          if (table === "monthly_report_dispatch_log") {
            return Promise.resolve({
              data: dispatchLog.has(`${USER_ID}:2026-11`) ? { id: "log-1" } : null,
              error: null,
            });
          }
          if (table === "profiles") {
            return Promise.resolve({
              data: { email: "user@example.test", plan: "premium" },
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        insert: (row: { user_id: string; report_month: string }) => {
          const k = `${row.user_id}:${row.report_month}`;
          if (dispatchLog.has(k)) {
            return Promise.resolve({ error: { code: "23505" } });
          }
          dispatchLog.add(k);
          return Promise.resolve({ error: null });
        },
        then: (resolve: (val: { data: unknown[]; error: null }) => void) => {
          if (table === "transactions") {
            resolve({
              data: TRANSACTIONS.filter((t) => t.user_id === USER_ID),
              error: null,
            });
          } else if (table === "categories") {
            resolve({ data: CATEGORIES, error: null });
          } else {
            resolve({ data: [], error: null });
          }
        },
      };
      return chain;
    };

    const mockSupabase = {
      from: (table: string) => makeQueryChain(table),
    } as unknown as Parameters<typeof runMonthlyReportCron>[0]["admin"];

    const mockSender = vi.fn(async (payload) => {
      sentEmails.push(payload);
      return { ok: true, statusCode: 200, id: "email-1" };
    });

    // First run sends the Tamil November report with PDF attached
    const res1 = await runMonthlyReportCron({
      admin: mockSupabase,
      now: istNineFifteenUtc,
      emailSender: mockSender,
    });
    expect(res1.sent).toBe(1);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.to).toBe("user@example.test");
    expect(sentEmails[0]!.subject).toContain("மாதாந்திர அறிக்கை");
    expect(sentEmails[0]!.html).toContain("900");
    expect(sentEmails[0]!.pdfFilename).toBe("money-manager-report-2026-11.pdf");
    expect(
      Buffer.from(sentEmails[0]!.pdfBase64, "base64").toString("latin1")
    ).toContain("%PDF-");

    // Second run during same 09:00-09:59 window NEVER duplicates
    const res2 = await runMonthlyReportCron({
      admin: mockSupabase,
      now: new Date("2026-12-01T04:10:00Z"), // 09:40 IST
      emailSender: mockSender,
    });
    expect(res2.sent).toBe(0);
    expect(res2.skippedDuplicate).toBe(1);
    expect(sentEmails).toHaveLength(1);

    // Manual 'dedupe: false' check (e.g. test email) still returns structured reason
    const manualRes = await sendMonthlyReportForUser({
      supabase: mockSupabase,
      userId: USER_ID,
      recipientEmail: "user@example.test",
      settings: {
        user_id: USER_ID,
        language: "en",
        currency: "INR",
        number_format: "auto",
        timezone: "Asia/Kolkata",
        week_start_day: "monday",
        monthly_report_email_enabled: true,
      },
      reportMonthKey: "2026-11",
      dedupe: false,
      emailSender: mockSender,
    });
    expect(manualRes.sent).toBe(true);
  });
});
