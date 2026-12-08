import type { AppLocale } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { computePeriodTotals } from "@/lib/dashboard/aggregations";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
} from "@/lib/money/amount";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";

export interface ExportCategoryRow {
  categoryId: string;
  label: string;
  expenseMinor: bigint;
  expenseDecimal: string;
  percentage: number;
  count: number;
}

export interface ExportReportSummary {
  startDate: string;
  endDate: string;
  totalIncome: string;
  totalExpense: string;
  netBalance: string;
  goalTransfersTotal: string;
  transactionCount: number;
  categorySummary: ExportCategoryRow[];
  transactions: LocalTransaction[];
}

export function buildExportReportSummary({
  transactions,
  categories,
  startDate,
  endDate,
  currency = "INR",
  locale = "en",
  uncategorizedLabel = "Other",
}: {
  transactions: LocalTransaction[];
  categories: LocalCategory[];
  startDate: string;
  endDate: string;
  currency?: string;
  locale?: AppLocale;
  uncategorizedLabel?: string;
}): ExportReportSummary {
  const inRange = transactions
    .filter((tx) => !tx.deleted_at && tx.tx_date >= startDate && tx.tx_date <= endDate)
    .sort((a, b) =>
      a.tx_date === b.tx_date
        ? b.tx_at.localeCompare(a.tx_at)
        : b.tx_date.localeCompare(a.tx_date)
    );

  const totals = computePeriodTotals({
    transactions: inRange,
    currency,
  });

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const catBuckets = new Map<string, { minor: bigint; count: number }>();
  let goalTransferMinor = BigInt(0);

  for (const tx of inRange) {
    const minor = parseDecimalMoneyToMinor(String(tx.amount), tx.currency || currency);
    if (tx.type === "goal_transfer") {
      goalTransferMinor = addMinor(goalTransferMinor, minor);
      continue;
    }
    if (tx.type !== "expense") continue;

    const key = tx.category_id && catMap.has(tx.category_id) ? tx.category_id : "other";
    const prev = catBuckets.get(key) ?? { minor: BigInt(0), count: 0 };
    catBuckets.set(key, {
      minor: addMinor(prev.minor, minor),
      count: prev.count + 1,
    });
  }

  const categorySummary: ExportCategoryRow[] = Array.from(catBuckets.entries())
    .sort((a, b) => (a[1].minor === b[1].minor ? 0 : a[1].minor > b[1].minor ? -1 : 1))
    .map(([key, bucket]) => {
      const cat = key === "other" ? undefined : catMap.get(key);
      const pct =
        totals.expenseMinor > BigInt(0)
          ? Math.round(Number((bucket.minor * BigInt(1000)) / totals.expenseMinor)) / 10
          : 0;
      return {
        categoryId: key,
        label: cat ? resolveCategoryLabel(cat, locale) : uncategorizedLabel,
        expenseMinor: bucket.minor,
        expenseDecimal: minorToDecimalString(bucket.minor, currency),
        percentage: pct,
        count: bucket.count,
      };
    });

  return {
    startDate,
    endDate,
    totalIncome: totals.income,
    totalExpense: totals.expense,
    netBalance: totals.net,
    goalTransfersTotal: minorToDecimalString(goalTransferMinor, currency),
    transactionCount: inRange.length,
    categorySummary,
    transactions: inRange,
  };
}

export async function generateExportExcelBuffer(params: {
  report: ExportReportSummary;
  categories: LocalCategory[];
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  uncategorizedLabel: string;
}): Promise<ArrayBuffer> {
  const { report, categories, currency, locale, uncategorizedLabel } = params;
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const summarySheet = wb.addWorksheet("Summary");
  summarySheet.addRow(["Money Manager Report"]);
  summarySheet.addRow(["Period", `${report.startDate} to ${report.endDate}`]);
  summarySheet.addRow(["Total Income", Number(report.totalIncome)]);
  summarySheet.addRow(["Total Expenses", Number(report.totalExpense)]);
  summarySheet.addRow(["Net Balance", Number(report.netBalance)]);
  summarySheet.addRow(["Goal Transfers", Number(report.goalTransfersTotal)]);
  summarySheet.addRow(["Entry Count", report.transactionCount]);

  const catSheet = wb.addWorksheet("Category Summary");
  catSheet.addRow(["Category", "Count", "Expenses", "Share (%)"]);
  for (const row of report.categorySummary) {
    catSheet.addRow([row.label, row.count, Number(row.expenseDecimal), row.percentage]);
  }

  const txSheet = wb.addWorksheet("Transactions");
  txSheet.addRow(["Date", "Type", "Category", "Item", "Amount", "Currency", "Note"]);
  for (const tx of report.transactions) {
    const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
    txSheet.addRow([
      tx.tx_date,
      tx.type,
      cat ? resolveCategoryLabel(cat, locale) : uncategorizedLabel,
      tx.item ?? "",
      Number(tx.amount),
      tx.currency || currency,
      tx.note ?? "",
    ]);
  }

  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

export async function generateExportPdfBuffer(params: {
  report: ExportReportSummary;
  categories: LocalCategory[];
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  uncategorizedLabel: string;
}): Promise<ArrayBuffer> {
  const { report, categories, currency, numberFormat, locale, uncategorizedLabel } =
    params;
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  doc.setFontSize(16);
  doc.text("Money Manager Statement", 40, 44);
  doc.setFontSize(10);
  doc.text(`Period: ${report.startDate} to ${report.endDate}`, 40, 62);

  autoTable(doc, {
    startY: 76,
    head: [["Metric", "Amount"]],
    body: [
      [
        "Total Income",
        formatCurrency(report.totalIncome, { currency, numberFormat, locale }),
      ],
      [
        "Total Expenses",
        formatCurrency(report.totalExpense, { currency, numberFormat, locale }),
      ],
      [
        "Net Balance",
        formatCurrency(report.netBalance, { currency, numberFormat, locale }),
      ],
      [
        "Goal Transfers",
        formatCurrency(report.goalTransfersTotal, { currency, numberFormat, locale }),
      ],
    ],
  });

  const afterSummaryY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
      ?.finalY ?? 170) + 18;

  if (report.categorySummary.length > 0) {
    autoTable(doc, {
      startY: afterSummaryY,
      head: [["Category", "Entries", "Total", "Share"]],
      body: report.categorySummary.map((r) => [
        r.label,
        String(r.count),
        formatCurrency(r.expenseDecimal, { currency, numberFormat, locale }),
        `${r.percentage}%`,
      ]),
    });
  }

  const afterCatsY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
      ?.finalY ?? afterSummaryY) + 18;

  autoTable(doc, {
    startY: afterCatsY,
    head: [["Date", "Type", "Category", "Item", "Amount"]],
    body: report.transactions.slice(0, 500).map((tx) => {
      const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
      return [
        tx.tx_date,
        tx.type,
        cat ? resolveCategoryLabel(cat, locale) : uncategorizedLabel,
        tx.item ?? "-",
        formatCurrency(String(tx.amount), {
          currency: tx.currency || currency,
          numberFormat,
          locale,
        }),
      ];
    }),
  });

  return doc.output("arraybuffer");
}
