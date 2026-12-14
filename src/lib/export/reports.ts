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
import type { StudioReportModel } from "@/lib/reports/reports";
import {
  configurePdfUnicodeFonts,
  type PdfFontController,
} from "@/lib/export/pdf-fonts";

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

function buildPdfTableTheme(pdfFonts: PdfFontController) {
  return {
    styles: { font: pdfFonts.baseFont },
    headStyles: { font: pdfFonts.baseFont, fontStyle: "bold" as const },
    didParseCell: (data: { cell: { text: string[]; styles: { font: string } } }) => {
      const txt = Array.isArray(data.cell.text) ? data.cell.text.join(" ") : "";
      if (txt) {
        data.cell.styles.font = pdfFonts.pickFont(txt);
      }
    },
  };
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

  const txSlice = report.transactions.slice(0, 500).map((tx) => {
    const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
    return {
      tx,
      catLabel: cat ? resolveCategoryLabel(cat, locale) : uncategorizedLabel,
      amountStr: formatCurrency(String(tx.amount), {
        currency: tx.currency || currency,
        numberFormat,
        locale,
      }),
    };
  });

  const summaryMoney = {
    income: formatCurrency(report.totalIncome, { currency, numberFormat, locale }),
    expense: formatCurrency(report.totalExpense, { currency, numberFormat, locale }),
    net: formatCurrency(report.netBalance, { currency, numberFormat, locale }),
    goalTransfers: formatCurrency(report.goalTransfersTotal, {
      currency,
      numberFormat,
      locale,
    }),
  };

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "a4",
    compress: true,
  });

  const sampleTexts = [
    summaryMoney.income,
    uncategorizedLabel,
    ...report.categorySummary.map((r) => r.label),
    ...txSlice.flatMap((r) => [r.catLabel, r.tx.item ?? "", r.amountStr]),
  ];
  const pdfFonts = await configurePdfUnicodeFonts(doc, sampleTexts);
  const tableTheme = buildPdfTableTheme(pdfFonts);
  const fmt = (decimalStr: string, cur = currency) =>
    formatPdfMoney(decimalStr, cur, numberFormat, locale, pdfFonts.unicodeReady);
  const lbl = (raw: string, fallback: string) =>
    toPdfSafeLabel(raw, fallback, pdfFonts.unicodeReady);

  doc.setFontSize(16);
  pdfFonts.drawText(doc, "Money Manager Statement", 40, 44, "bold");
  doc.setFontSize(10);
  pdfFonts.drawText(doc, `Period: ${report.startDate} to ${report.endDate}`, 40, 62);

  autoTable(doc, {
    ...tableTheme,
    startY: 76,
    head: [["Metric", "Amount"]],
    body: [
      ["Total Income", fmt(report.totalIncome)],
      ["Total Expenses", fmt(report.totalExpense)],
      ["Net Balance", fmt(report.netBalance)],
      ["Goal Transfers", fmt(report.goalTransfersTotal)],
    ],
  });

  const afterSummaryY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
      ?.finalY ?? 170) + 18;

  if (report.categorySummary.length > 0) {
    autoTable(doc, {
      ...tableTheme,
      startY: afterSummaryY,
      head: [["Category", "Entries", "Total", "Share"]],
      body: report.categorySummary.map((r, idx) => [
        lbl(r.label, `Category ${idx + 1}`),
        String(r.count),
        fmt(r.expenseDecimal),
        `${r.percentage}%`,
      ]),
    });
  }

  const afterCatsY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
      ?.finalY ?? afterSummaryY) + 18;

  autoTable(doc, {
    ...tableTheme,
    startY: afterCatsY,
    head: [["Date", "Type", "Category", "Item", "Amount"]],
    body: txSlice.map((entry, idx) => [
      entry.tx.tx_date,
      entry.tx.type,
      lbl(entry.catLabel, `Category ${idx + 1}`),
      lbl(entry.tx.item ?? "-", "-"),
      fmt(String(entry.tx.amount), entry.tx.currency || currency),
    ]),
  });

  return doc.output("arraybuffer");
}

function formatPdfMoney(
  decimalStr: string,
  currency: string,
  numberFormat: NumberFormatMode,
  locale: AppLocale,
  unicodeReady = false
): string {
  const formatted = formatCurrency(decimalStr, { currency, numberFormat, locale });
  if (unicodeReady) {
    return formatted;
  }
  return formatted.replace(/[₹€£]/g, `${currency} `);
}

function toPdfSafeLabel(raw: string, fallback: string, unicodeReady = false): string {
  const trimmed = raw.trim();
  if (unicodeReady) {
    return trimmed.length > 0 ? trimmed : fallback;
  }
  const asciiOnly = trimmed.replace(/[^\x20-\x7E]/g, "").trim();
  return asciiOnly.length > 0 ? asciiOnly : fallback;
}

export async function generateStudioReportExcelBuffer(params: {
  report: StudioReportModel;
  categories: LocalCategory[];
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  uncategorizedLabel: string;
}): Promise<ArrayBuffer> {
  const { report, currency } = params;
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Money Manager";

  const summarySheet = wb.addWorksheet("Report Summary");
  summarySheet.addRow(["Metric", "Value"]);
  summarySheet.addRow(["Period From", report.filters.dateFrom]);
  summarySheet.addRow(["Period To", report.filters.dateTo]);
  summarySheet.addRow(["Tab", report.filters.tab]);
  summarySheet.addRow(["As Of", report.asOfIso]);
  summarySheet.addRow(["Total Income", Number(report.totals.incomeDecimal)]);
  summarySheet.addRow(["Total Expenses", Number(report.totals.expenseDecimal)]);
  summarySheet.addRow(["Net Balance", Number(report.totals.balanceDecimal)]);
  summarySheet.addRow(["Goal Transfers", Number(report.totals.goalTransfersDecimal)]);
  summarySheet.addRow([
    "Savings Rate",
    report.totals.savingsRate !== null ? `${report.totals.savingsRate}%` : "-",
  ]);
  summarySheet.addRow(["Entries", report.totals.count]);
  summarySheet.addRow(["Currency", currency]);

  const catSheet = wb.addWorksheet("Categories");
  catSheet.addRow(["Category", "Amount", "Share (%)", "Entries"]);
  for (const row of report.categoryBreakdown) {
    catSheet.addRow([row.label, Number(row.amountDecimal), row.percentage, row.count]);
  }

  const pivotSheet = wb.addWorksheet("Category Pivot");
  pivotSheet.addRow(["Category", ...report.pivotMonths, "Total"]);
  for (const row of report.pivotRows) {
    pivotSheet.addRow([
      row.label,
      ...report.pivotMonths.map((m) => Number(row.monthTotalsDecimal[m] ?? "0")),
      Number(row.totalDecimal),
    ]);
  }
  pivotSheet.addRow([
    "Total",
    ...report.pivotMonths.map((m) => Number(report.pivotColumnTotalsDecimal[m] ?? "0")),
    Number(report.pivotGrandTotalDecimal),
  ]);

  const weekdaySheet = wb.addWorksheet("Weekday Pattern");
  weekdaySheet.addRow(["Weekday", "Total Expense", "Entries"]);
  for (const w of report.weekdayPattern) {
    weekdaySheet.addRow([w.label, Number(w.totalOutDecimal), w.count]);
  }

  const topSheet = wb.addWorksheet("Top Expenses");
  topSheet.addRow(["Date", "Item", "Category", "Need/Want", "Amount"]);
  for (const item of report.topExpenses) {
    topSheet.addRow([
      item.txDate,
      item.item ?? "-",
      item.categoryLabel,
      item.needWant ?? "-",
      Number(item.amountDecimal),
    ]);
  }

  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

export async function generateStudioReportPdfBuffer(params: {
  report: StudioReportModel;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  title?: string;
}): Promise<ArrayBuffer> {
  const { report, currency, numberFormat, locale, title } = params;
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "a4",
    compress: true,
  });

  const rawHeading = title ?? "Money Manager Financial Report";
  const sampleTexts = [
    rawHeading,
    formatCurrency(report.totals.incomeDecimal, { currency, numberFormat, locale }),
    ...report.categoryBreakdown.map((r) => r.label),
    ...report.pivotRows.map((r) => r.label),
    ...report.topExpenses.flatMap((e) => [e.item ?? "", e.categoryLabel]),
  ];
  const pdfFonts = await configurePdfUnicodeFonts(doc, sampleTexts);
  const tableTheme = buildPdfTableTheme(pdfFonts);
  const fmt = (decimalStr: string) =>
    formatPdfMoney(decimalStr, currency, numberFormat, locale, pdfFonts.unicodeReady);
  const lbl = (raw: string, fallback: string) =>
    toPdfSafeLabel(raw, fallback, pdfFonts.unicodeReady);

  const heading = lbl(rawHeading, "Money Manager Financial Report");
  doc.setFontSize(16);
  doc.setTextColor(17, 34, 23);
  pdfFonts.drawText(doc, heading, 40, 42, "bold");

  doc.setFontSize(9.5);
  doc.setTextColor(75, 92, 82);
  pdfFonts.drawText(
    doc,
    `Period: ${report.filters.dateFrom} to ${report.filters.dateTo} | Mode: ${report.filters.tab.toUpperCase()} | As of: ${report.asOfIso.slice(0, 16).replace("T", " ")} UTC`,
    40,
    58
  );

  // Visual bar chart: Income vs Expense vs Net
  const chartTop = 74;
  doc.setDrawColor(214, 224, 217);
  doc.setFillColor(246, 249, 247);
  doc.roundedRect(40, chartTop, 515, 86, 6, 6, "FD");
  doc.setFontSize(10);
  doc.setTextColor(17, 34, 23);
  pdfFonts.drawText(doc, "Cashflow Visual Overview", 52, chartTop + 18, "bold");

  const inVal = Math.max(0, Number(report.totals.incomeDecimal));
  const outVal = Math.max(0, Number(report.totals.expenseDecimal));
  const maxBar = Math.max(inVal, outVal, 1);
  const maxBarWidth = 300;

  doc.setFontSize(8.5);
  doc.setTextColor(34, 84, 61);
  pdfFonts.drawText(doc, "Income", 52, chartTop + 38);
  doc.setFillColor(22, 133, 86);
  doc.rect(120, chartTop + 30, Math.max(4, (inVal / maxBar) * maxBarWidth), 10, "F");
  pdfFonts.drawText(doc, fmt(report.totals.incomeDecimal), 430, chartTop + 38);

  doc.setTextColor(153, 45, 45);
  pdfFonts.drawText(doc, "Expenses", 52, chartTop + 56);
  doc.setFillColor(209, 67, 67);
  doc.rect(120, chartTop + 48, Math.max(4, (outVal / maxBar) * maxBarWidth), 10, "F");
  pdfFonts.drawText(doc, fmt(report.totals.expenseDecimal), 430, chartTop + 56);

  doc.setTextColor(35, 52, 42);
  pdfFonts.drawText(doc, "Net Balance", 52, chartTop + 74);
  pdfFonts.drawText(doc, fmt(report.totals.balanceDecimal), 430, chartTop + 74);

  autoTable(doc, {
    ...tableTheme,
    startY: chartTop + 100,
    head: [["Metric", "Amount"]],
    body: [
      ["Total Income", fmt(report.totals.incomeDecimal)],
      ["Total Expenses", fmt(report.totals.expenseDecimal)],
      ["Net Balance", fmt(report.totals.balanceDecimal)],
      ["Goal Transfers", fmt(report.totals.goalTransfersDecimal)],
      [
        "Savings Rate",
        report.totals.savingsRate !== null ? `${report.totals.savingsRate}%` : "-",
      ],
      ["Entries", String(report.totals.count)],
    ],
  });

  let nextY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
      ?.finalY ?? 260) + 16;

  // Visual horizontal category share chart inside PDF
  const topCats = report.categoryBreakdown.slice(0, 5);
  if (topCats.length > 0 && nextY < 680) {
    doc.setFontSize(10.5);
    doc.setTextColor(17, 34, 23);
    pdfFonts.drawText(doc, "Top Spending Categories Chart", 40, nextY, "bold");
    nextY += 12;

    topCats.forEach((cat, idx) => {
      const y = nextY + idx * 16;
      doc.setFontSize(8.5);
      doc.setTextColor(40, 48, 43);
      pdfFonts.drawText(
        doc,
        lbl(cat.label, `Category ${idx + 1}`).slice(0, 18),
        40,
        y + 8
      );
      doc.setFillColor(230, 236, 232);
      doc.rect(145, y + 1, 240, 8, "F");
      doc.setFillColor(22, 133, 86);
      doc.rect(145, y + 1, Math.max(3, (cat.percentage / 100) * 240), 8, "F");
      pdfFonts.drawText(
        doc,
        `${fmt(cat.amountDecimal)} (${cat.percentage}%)`,
        395,
        y + 8
      );
    });
    nextY += topCats.length * 16 + 14;
  }

  if (report.categoryBreakdown.length > 0) {
    autoTable(doc, {
      ...tableTheme,
      startY: nextY,
      head: [["Category", "Amount", "Share", "Entries"]],
      body: report.categoryBreakdown.map((r, idx) => [
        lbl(r.label, `Category ${idx + 1}`),
        fmt(r.amountDecimal),
        `${r.percentage}%`,
        String(r.count),
      ]),
    });
    nextY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
        ?.finalY ?? nextY) + 14;
  }

  if (report.pivotRows.length > 0) {
    autoTable(doc, {
      ...tableTheme,
      startY: nextY,
      head: [["Category", ...report.pivotMonths, "Total"]],
      body: [
        ...report.pivotRows
          .slice(0, 15)
          .map((r, idx) => [
            lbl(r.label, `Category ${idx + 1}`),
            ...report.pivotMonths.map((m) => fmt(r.monthTotalsDecimal[m] ?? "0.00")),
            fmt(r.totalDecimal),
          ]),
        [
          "Total",
          ...report.pivotMonths.map((m) =>
            fmt(report.pivotColumnTotalsDecimal[m] ?? "0.00")
          ),
          fmt(report.pivotGrandTotalDecimal),
        ],
      ],
    });
    nextY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
        ?.finalY ?? nextY) + 14;
  }

  if (report.topExpenses.length > 0) {
    autoTable(doc, {
      ...tableTheme,
      startY: nextY,
      head: [["Date", "Item", "Category", "Amount"]],
      body: report.topExpenses.map((e, idx) => [
        e.txDate,
        lbl(e.item ?? "-", `Expense ${idx + 1}`),
        lbl(e.categoryLabel, "Other"),
        fmt(e.amountDecimal),
      ]),
    });
  }

  return doc.output("arraybuffer");
}
