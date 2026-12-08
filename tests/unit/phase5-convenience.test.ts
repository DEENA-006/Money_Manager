import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { parseSmartBarInput } from "@/lib/parser/smart-bar";
import {
  normalizeMerchantKey,
  parseUpiBankHistoryText,
  type MerchantMappingRecord,
} from "@/lib/import/upi-parser";
import {
  buildImportTemplateCsv,
  buildImportTemplateXlsx,
  detectDefaultColumnMapping,
  parseExcelOrCsvArrayBuffer,
  prepareTabularImportRows,
  validateImportSpreadsheetFile,
} from "@/lib/import/tabular-parser";
import {
  buildExportReportSummary,
  generateExportExcelBuffer,
  generateExportPdfBuffer,
} from "@/lib/export/reports";
import {
  buildDecisionInsights,
  type MonthForecastSummary,
} from "@/lib/decisions/forecast";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_FILE_BYTES,
  validateUploadFileLimits,
} from "@/lib/validation/phase5";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";

const USER_ID = "user-phase5";
const TODAY = "2026-12-07";

function buildAllDefaultCategories(): LocalCategory[] {
  const defs: Array<{ key: string; name: string; type: "expense" | "income" }> = [
    { key: "food", name: "Food", type: "expense" },
    { key: "snacks", name: "Snacks", type: "expense" },
    { key: "transport_fuel", name: "Transport/Fuel", type: "expense" },
    { key: "rent", name: "Rent", type: "expense" },
    { key: "bills", name: "Bills", type: "expense" },
    { key: "health", name: "Health", type: "expense" },
    { key: "groceries", name: "Groceries", type: "expense" },
    { key: "clothes", name: "Clothes", type: "expense" },
    { key: "education", name: "Education", type: "expense" },
    { key: "gifts_festivals", name: "Gifts/Festivals", type: "expense" },
    { key: "loans", name: "Loans", type: "expense" },
    { key: "others", name: "Others", type: "expense" },
    { key: "salary_income", name: "Salary/Income", type: "income" },
  ];
  return defs.map((d, i) => ({
    id: `cat-${d.key}`,
    user_id: USER_ID,
    household_id: null,
    system_key: d.key,
    name: d.name,
    is_custom_name: false,
    icon: "tag",
    type: d.type,
    is_hidden: false,
    sort_order: i,
    updated_at: "2026-12-01T00:00:00.000Z",
  }));
}

describe("Phase 5 — Voice & Smart Bar multilingual phrase parsing (20+ EN, TA, HI)", () => {
  const categories = buildAllDefaultCategories();

  const voicePhrases: Array<{
    spoken: string;
    locale: "en" | "ta" | "hi";
    expectedAmount: string;
    expectedType: "expense" | "income";
    expectedCategoryId: string;
    expectedDate: string | null;
  }> = [
    {
      spoken: "spent 45 rupees on tea today",
      locale: "en",
      expectedAmount: "45",
      expectedType: "expense",
      expectedCategoryId: "cat-snacks",
      expectedDate: "2026-12-07",
    },
    {
      spoken: "paid 600 for petrol yesterday",
      locale: "en",
      expectedAmount: "600",
      expectedType: "expense",
      expectedCategoryId: "cat-transport_fuel",
      expectedDate: "2026-12-06",
    },
    {
      spoken: "bought groceries 1250",
      locale: "en",
      expectedAmount: "1250",
      expectedType: "expense",
      expectedCategoryId: "cat-groceries",
      expectedDate: null,
    },
    {
      spoken: "earned 45000 salary today",
      locale: "en",
      expectedAmount: "45000",
      expectedType: "income",
      expectedCategoryId: "cat-salary_income",
      expectedDate: "2026-12-07",
    },
    {
      spoken: "lunch 220 today",
      locale: "en",
      expectedAmount: "220",
      expectedType: "expense",
      expectedCategoryId: "cat-food",
      expectedDate: "2026-12-07",
    },
    {
      spoken: "auto 120",
      locale: "en",
      expectedAmount: "120",
      expectedType: "expense",
      expectedCategoryId: "cat-transport_fuel",
      expectedDate: null,
    },
    {
      spoken: "coffee 85",
      locale: "en",
      expectedAmount: "85",
      expectedType: "expense",
      expectedCategoryId: "cat-snacks",
      expectedDate: null,
    },
    {
      spoken: "dinner 450",
      locale: "en",
      expectedAmount: "450",
      expectedType: "expense",
      expectedCategoryId: "cat-food",
      expectedDate: null,
    },
    {
      spoken: "milk 65 today",
      locale: "en",
      expectedAmount: "65",
      expectedType: "expense",
      expectedCategoryId: "cat-groceries",
      expectedDate: "2026-12-07",
    },
    {
      spoken: "doctor consultation 500",
      locale: "en",
      expectedAmount: "500",
      expectedType: "expense",
      expectedCategoryId: "cat-health",
      expectedDate: null,
    },
    {
      spoken: "electricity bill 950 yesterday",
      locale: "en",
      expectedAmount: "950",
      expectedType: "expense",
      expectedCategoryId: "cat-bills",
      expectedDate: "2026-12-06",
    },
    {
      spoken: "pharmacy medicine 320",
      locale: "en",
      expectedAmount: "320",
      expectedType: "expense",
      expectedCategoryId: "cat-health",
      expectedDate: null,
    },
    {
      spoken: "shirt 999",
      locale: "en",
      expectedAmount: "999",
      expectedType: "expense",
      expectedCategoryId: "cat-clothes",
      expectedDate: null,
    },
    {
      spoken: "school book 350",
      locale: "en",
      expectedAmount: "350",
      expectedType: "expense",
      expectedCategoryId: "cat-education",
      expectedDate: null,
    },
    {
      spoken: "flight ticket 5200",
      locale: "en",
      expectedAmount: "5200",
      expectedType: "expense",
      expectedCategoryId: "cat-transport_fuel",
      expectedDate: null,
    },
    {
      spoken: "house rent 15000",
      locale: "en",
      expectedAmount: "15000",
      expectedType: "expense",
      expectedCategoryId: "cat-rent",
      expectedDate: null,
    },
    {
      spoken: "internet recharge 799",
      locale: "en",
      expectedAmount: "799",
      expectedType: "expense",
      expectedCategoryId: "cat-bills",
      expectedDate: null,
    },
    {
      spoken: "received bonus 10000 today",
      locale: "en",
      expectedAmount: "10000",
      expectedType: "income",
      expectedCategoryId: "cat-salary_income",
      expectedDate: "2026-12-07",
    },
    {
      spoken: "biscuit snacks 90",
      locale: "en",
      expectedAmount: "90",
      expectedType: "expense",
      expectedCategoryId: "cat-snacks",
      expectedDate: null,
    },
    {
      spoken: "vegetables 400",
      locale: "en",
      expectedAmount: "400",
      expectedType: "expense",
      expectedCategoryId: "cat-groceries",
      expectedDate: null,
    },
    // Tamil voice samples
    {
      spoken: "காலை காபி 45 இன்று",
      locale: "ta",
      expectedAmount: "45",
      expectedType: "expense",
      expectedCategoryId: "cat-snacks",
      expectedDate: "2026-12-07",
    },
    {
      spoken: "பெட்ரோல் 500 நேற்று",
      locale: "ta",
      expectedAmount: "500",
      expectedType: "expense",
      expectedCategoryId: "cat-transport_fuel",
      expectedDate: "2026-12-06",
    },
    {
      spoken: "சம்பளம் 30000 இன்று",
      locale: "ta",
      expectedAmount: "30000",
      expectedType: "income",
      expectedCategoryId: "cat-salary_income",
      expectedDate: "2026-12-07",
    },
    // Hindi voice samples
    {
      spoken: "आज चाय 50 रुपये",
      locale: "hi",
      expectedAmount: "50",
      expectedType: "expense",
      expectedCategoryId: "cat-snacks",
      expectedDate: "2026-12-07",
    },
    {
      spoken: "कल पेट्रोल 600",
      locale: "hi",
      expectedAmount: "600",
      expectedType: "expense",
      expectedCategoryId: "cat-transport_fuel",
      expectedDate: "2026-12-06",
    },
    {
      spoken: "दवाई 300",
      locale: "hi",
      expectedAmount: "300",
      expectedType: "expense",
      expectedCategoryId: "cat-health",
      expectedDate: null,
    },
    {
      spoken: "वेतन 40000 आज",
      locale: "hi",
      expectedAmount: "40000",
      expectedType: "income",
      expectedCategoryId: "cat-salary_income",
      expectedDate: "2026-12-07",
    },
  ];

  it("parses 20+ English, Tamil, and Hindi spoken phrases into structured confirmation fields", () => {
    for (const c of voicePhrases) {
      const res = parseSmartBarInput(c.spoken, categories, TODAY, c.locale);
      expect(res.amount, c.spoken).toBe(c.expectedAmount);
      expect(res.type, c.spoken).toBe(c.expectedType);
      expect(res.categoryId, c.spoken).toBe(c.expectedCategoryId);
      expect(res.txDate, c.spoken).toBe(c.expectedDate);
      expect(res.hasAnySignal, c.spoken).toBe(true);
    }
  });
});

describe("Phase 5 — File upload limits, UPI parser & remembered merchant mappings", () => {
  const categories = buildAllDefaultCategories();

  it("rejects files over 5 MB or unsupported MIME/extensions", () => {
    expect(
      validateUploadFileLimits(
        "receipt.webp",
        MAX_FILE_BYTES + 1,
        "image/webp",
        ALLOWED_RECEIPT_MIME_TYPES
      )
    ).toEqual({ ok: false, code: "too_large" });

    expect(
      validateUploadFileLimits(
        "script.exe",
        500,
        "application/x-msdownload",
        ALLOWED_RECEIPT_MIME_TYPES
      )
    ).toEqual({ ok: false, code: "invalid_type" });

    expect(
      validateImportSpreadsheetFile({ name: "huge.xlsx", size: MAX_FILE_BYTES + 10 })
    ).toEqual({ ok: false, code: "too_large" });

    expect(validateImportSpreadsheetFile({ name: "macro.xlsm", size: 2048 })).toEqual({
      ok: false,
      code: "invalid_type",
    });
  });

  it("remembers merchant->category choices and isolates lines missing date or amount to needs_review", () => {
    const remembered: MerchantMappingRecord[] = [
      {
        id: "m1",
        user_id: USER_ID,
        normalized_merchant: normalizeMerchantKey("Swiggy"),
        category_id: "cat-food",
        type: "expense",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];

    const text = [
      "05/12/2026 Paid Rs 350.00 to Swiggy Ref 987654",
      "2026-12-06 Received INR 25000 Salary Credit",
      "Swiggy dinner paid 400", // missing date -> MUST NOT guess date
      "07/12/2026 Uber ride", // missing amount -> MUST NOT guess amount
    ].join("\n");

    const parsed = parseUpiBankHistoryText({
      rawText: text,
      categories,
      merchantMappings: remembered,
      todayDate: TODAY,
      currency: "INR",
      locale: "en",
    });

    expect(parsed).toHaveLength(4);
    expect(parsed[0]!.status).toBe("ready");
    expect(parsed[0]!.txDate).toBe("2026-12-05");
    expect(parsed[0]!.amount).toBe("350.00");
    expect(parsed[0]!.type).toBe("expense");
    expect(parsed[0]!.categoryId).toBe("cat-food");

    expect(parsed[1]!.status).toBe("ready");
    expect(parsed[1]!.type).toBe("income");
    expect(parsed[1]!.amount).toBe("25000");

    expect(parsed[2]!.status).toBe("needs_review");
    expect(parsed[2]!.txDate).toBeNull();
    expect(parsed[2]!.reason).toBe("missing_date");

    expect(parsed[3]!.status).toBe("needs_review");
    expect(parsed[3]!.amount).toBeNull();
    expect(parsed[3]!.reason).toBe("missing_amount");
  });
});

describe("Phase 5 — Excel / CSV parsing, duplicate prevention, and Export math", () => {
  const categories = buildAllDefaultCategories();

  it("builds template CSV & XLSX, parses .xlsx buffers, routes invalid rows to needsReview, and dedupes re-imports to 0 duplicates", async () => {
    const csvTemplate = buildImportTemplateCsv();
    expect(csvTemplate).toContain("Date,Item,Amount,Type,Category,Note");

    const xlsxTemplate = await buildImportTemplateXlsx();
    const rawTable = await parseExcelOrCsvArrayBuffer({
      fileName: "template.xlsx",
      byteLength: xlsxTemplate.byteLength,
      buffer: xlsxTemplate,
    });
    expect(rawTable.rows).toHaveLength(3);

    const mapping = detectDefaultColumnMapping(rawTable.headers);
    expect(mapping.dateCol).toBe("Date");
    expect(mapping.itemCol).toBe("Item");
    expect(mapping.amountCol).toBe("Amount");

    const firstPass = prepareTabularImportRows({
      rows: [
        ...rawTable.rows,
        {
          Date: "not-a-date",
          Item: "Bad Date Row",
          Amount: "150",
          Type: "expense",
          Category: "Food",
          Note: "",
        },
        {
          Date: "06/12/2026",
          Item: "Blank Amount Row",
          Amount: "",
          Type: "expense",
          Category: "Food",
          Note: "",
        },
      ],
      mapping,
      dateFormat: "auto",
      existingTransactions: [],
      categories,
      merchantMappings: [],
      defaultCurrency: "INR",
      locale: "en",
    });

    expect(firstPass.ready).toHaveLength(3);
    expect(firstPass.duplicates).toHaveLength(0);
    expect(firstPass.needsReview).toHaveLength(2);
    expect(firstPass.needsReview[0]!.txDate).toBeNull();
    expect(firstPass.needsReview[1]!.amount).toBeNull();

    // Simulate existing committed rows from firstPass -> importing same file again produces 0 new rows
    const committedAsExisting: LocalTransaction[] = firstPass.ready.map((r, idx) => ({
      id: `tx-${idx}`,
      user_id: USER_ID,
      household_id: null,
      category_id: r.categoryId,
      type: r.type,
      amount: r.amount!,
      currency: "INR",
      item: r.item,
      note: r.note,
      tx_date: r.txDate!,
      tx_at: `${r.txDate}T12:00:00.000Z`,
      need_want: null,
      is_private: false,
      source: "import",
      client_tx_id: `ctx-${idx}`,
      recurring_rule_id: null,
      created_at: "2026-12-07T00:00:00.000Z",
      updated_at: "2026-12-07T00:00:00.000Z",
      deleted_at: null,
    }));

    const secondPass = prepareTabularImportRows({
      rows: rawTable.rows,
      mapping,
      dateFormat: "auto",
      existingTransactions: committedAsExisting,
      categories,
      merchantMappings: [],
      defaultCurrency: "INR",
      locale: "en",
    });

    expect(secondPass.ready).toHaveLength(0);
    expect(secondPass.duplicates).toHaveLength(3);
  });

  it("exports valid Excel (.xlsx) and PDF (.pdf) reports with exact integer minor-unit totals and category summary", async () => {
    const txs: LocalTransaction[] = [
      {
        id: "t1",
        user_id: USER_ID,
        household_id: null,
        category_id: "cat-salary_income",
        type: "income",
        amount: "50000.00",
        currency: "INR",
        item: "Salary",
        note: null,
        tx_date: "2026-12-01",
        tx_at: "2026-12-01T12:00:00.000Z",
        need_want: null,
        is_private: false,
        source: "manual",
        client_tx_id: "c1",
        recurring_rule_id: null,
        created_at: "2026-12-01T12:00:00.000Z",
        updated_at: "2026-12-01T12:00:00.000Z",
        deleted_at: null,
      },
      {
        id: "t2",
        user_id: USER_ID,
        household_id: null,
        category_id: "cat-snacks",
        type: "expense",
        amount: "1200.50",
        currency: "INR",
        item: "Cafe & Snacks",
        note: null,
        tx_date: "2026-12-05",
        tx_at: "2026-12-05T12:00:00.000Z",
        need_want: "want",
        is_private: false,
        source: "voice",
        client_tx_id: "c2",
        recurring_rule_id: null,
        created_at: "2026-12-05T12:00:00.000Z",
        updated_at: "2026-12-05T12:00:00.000Z",
        deleted_at: null,
      },
      {
        id: "t3",
        user_id: USER_ID,
        household_id: null,
        category_id: "cat-groceries",
        type: "expense",
        amount: "800.25",
        currency: "INR",
        item: "Market",
        note: null,
        tx_date: "2026-12-06",
        tx_at: "2026-12-06T12:00:00.000Z",
        need_want: "need",
        is_private: false,
        source: "manual",
        client_tx_id: "c3",
        recurring_rule_id: null,
        created_at: "2026-12-06T12:00:00.000Z",
        updated_at: "2026-12-06T12:00:00.000Z",
        deleted_at: null,
      },
    ];

    const summary = buildExportReportSummary({
      transactions: txs,
      categories,
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      currency: "INR",
      locale: "en",
    });

    expect(summary.totalIncome).toBe("50000.00");
    expect(summary.totalExpense).toBe("2000.75");
    expect(summary.netBalance).toBe("47999.25");
    expect(summary.categorySummary).toHaveLength(2);
    expect(summary.categorySummary[0]!.label).toBe("Snacks");
    expect(summary.categorySummary[0]!.expenseDecimal).toBe("1200.50");

    const xlsxBuf = await generateExportExcelBuffer({
      report: summary,
      categories,
      currency: "INR",
      numberFormat: "indian",
      locale: "en",
      uncategorizedLabel: "Others",
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf);
    expect(wb.getWorksheet("Summary")).toBeDefined();
    expect(wb.getWorksheet("Category Summary")).toBeDefined();
    expect(wb.getWorksheet("Transactions")).toBeDefined();

    const pdfBuf = await generateExportPdfBuffer({
      report: summary,
      categories,
      currency: "INR",
      numberFormat: "indian",
      locale: "en",
      uncategorizedLabel: "Others",
    });
    const header = new TextDecoder().decode(new Uint8Array(pdfBuf).slice(0, 5));
    expect(header).toBe("%PDF-");
  });
});

describe("Phase 5 — Plain-language rule-based insights (1/3 reduction savings)", () => {
  it("computes exact 1/3 savings insight via integer minor-unit arithmetic (no AI, no float drift)", () => {
    const forecast: MonthForecastSummary = {
      monthKey: "2026-12",
      totalDaysInMonth: 31,
      daysElapsed: 7,
      remainingDaysInclusive: 25,
      actualIncomeMinor: BigInt(5000000),
      actualExpenseMinor: BigInt(120000),
      expectedRecurringIncomeMinor: BigInt(0),
      expectedRecurringExpenseMinor: BigInt(0),
      upcomingBillsMinor: BigInt(0),
      upcomingLoanEmisMinor: BigInt(0),
      upcomingPlannedExpensesMinor: BigInt(0),
      projectedFuturePaceExpenseMinor: BigInt(0),
      projectedMonthEndBalanceMinor: BigInt(4880000),
      projectedMonthEndBalanceDecimal: "48800.00",
      availableForRestOfMonthMinor: BigInt(4880000),
      safeToSpendPerDayMinor: BigInt(195200),
      safeToSpendPerDayDecimal: "1952.00",
      hasHistory: true,
    };

    const insights = buildDecisionInsights({
      forecast,
      budgetProgress: [],
      emergencyCoverage: {
        hasEmergencyGoal: false,
        emergencySavedMinor: BigInt(0),
        emergencySavedDecimal: "0.00",
        averageMonthlyExpenseMinor: BigInt(0),
        averageMonthlyExpenseDecimal: "0.00",
        monthsCovered: null,
        activeMonthsUsed: 0,
      },
      leftoverAllocatableMinor: BigInt(0),
      categorySpend: {
        totalMinor: BigInt(120000),
        totalDecimal: "1200.00",
        slices: [
          {
            categoryId: "cat-snacks",
            label: "Snacks",
            icon: "coffee",
            amountMinor: BigInt(120000),
            amountDecimal: "1200.00",
            valueNumber: 1200,
            percentage: 100,
            color: "#16a34a",
            pattern: "solid",
          },
        ],
      },
      loans: [],
      billsDues: [],
      plannedExpenses: [],
      todayDate: TODAY,
      prevMonthExpenseMinor: BigInt(240000),
      currency: "INR",
      numberFormat: "indian",
      locale: "en",
      t: (key, params) => {
        if (key === "dashboard.insights.cutThirdSavings") {
          return `${params?.category} cost ${params?.amount} this month. Cutting it by a third would save ${params?.saved}.`;
        }
        if (key === "dashboard.insights.spendDownVsLastMonth") {
          return `Spending is down ${params?.pct}% (${params?.amount}) compared to last month.`;
        }
        return key;
      },
    });

    const cutInsight = insights.find((i) => i.kind === "cut_third_savings");
    expect(cutInsight?.title).toBe(
      "Snacks cost ₹1,200 this month. Cutting it by a third would save ₹400."
    );
    const compareInsight = insights.find((i) => i.kind === "spend_comparison");
    expect(compareInsight?.title).toBe(
      "Spending is down 50% (₹1,200) compared to last month."
    );
  });
});
