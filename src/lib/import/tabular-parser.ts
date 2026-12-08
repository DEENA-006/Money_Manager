import type { AppLocale } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";
import { normalizeDuplicateItem } from "@/lib/offline/sync";
import { isoDateSchema } from "@/lib/validation/phase1";
import { MAX_FILE_BYTES } from "@/lib/validation/phase5";
import {
  normalizeMerchantKey,
  type MerchantMappingRecord,
} from "@/lib/import/upi-parser";

export type ImportDateFormat = "auto" | "dmy" | "ymd" | "mdy";

export interface ColumnMappingConfig {
  dateCol: string;
  itemCol: string;
  amountCol: string;
  typeCol: string;
  categoryCol: string;
  noteCol: string;
}

export interface TabularRawData {
  headers: string[];
  rows: Record<string, string>[];
}

export interface PreparedTabularRow {
  rowIndex: number;
  rawDate: string;
  rawItem: string;
  rawAmount: string;
  rawType: string;
  rawCategory: string;
  rawNote: string;
  txDate: string | null;
  amount: string | null;
  type: "income" | "expense";
  item: string;
  note: string | null;
  categoryId: string | null;
  merchantKey: string;
  status: "ready" | "duplicate" | "needs_review";
  reason: "missing_or_invalid_date" | "missing_or_invalid_amount" | "duplicate" | null;
}

export function validateImportSpreadsheetFile(file: {
  name: string;
  size: number;
}):
  | { ok: true; ext: ".csv" | ".xlsx" }
  | { ok: false; code: "empty" | "too_large" | "invalid_type" } {
  if (!file.name || file.size <= 0) return { ok: false, code: "empty" };
  if (file.size > MAX_FILE_BYTES) return { ok: false, code: "too_large" };
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".csv")) return { ok: true, ext: ".csv" };
  if (lower.endsWith(".xlsx")) return { ok: true, ext: ".xlsx" };
  return { ok: false, code: "invalid_type" };
}

export function parseCsvText(csvText: string): TabularRawData {
  const rows: string[][] = [];
  let curRow: string[] = [];
  let curField = "";
  let inQuotes = false;

  const clean = csvText.replace(/^\uFEFF/, "");
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        curField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        curField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      curRow.push(curField.trim());
      curField = "";
    } else if (ch === "\n") {
      curRow.push(curField.trim());
      if (curRow.some((cell) => cell.length > 0)) {
        rows.push(curRow);
      }
      curRow = [];
      curField = "";
    } else if (ch !== "\r") {
      curField += ch;
    }
  }
  curRow.push(curField.trim());
  if (curRow.some((cell) => cell.length > 0)) {
    rows.push(curRow);
  }

  if (rows.length === 0) return { headers: [], rows: [] };
  const headers = rows[0]!.map((h, idx) => h || `Column ${idx + 1}`);
  const dataRows = rows.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? "";
    });
    return obj;
  });

  return { headers, rows: dataRows };
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, "0");
    const d = String(val.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if ("result" in obj && obj.result !== undefined) return cellToString(obj.result);
    if ("text" in obj && typeof obj.text === "string") return obj.text.trim();
    return "";
  }
  return String(val).trim();
}

export async function parseExcelOrCsvArrayBuffer(params: {
  fileName: string;
  byteLength: number;
  buffer: ArrayBuffer;
}): Promise<TabularRawData> {
  const check = validateImportSpreadsheetFile({
    name: params.fileName,
    size: params.byteLength,
  });
  if (!check.ok) {
    throw new Error(check.code);
  }

  if (check.ext === ".csv") {
    const text = new TextDecoder("utf-8").decode(new Uint8Array(params.buffer));
    return parseCsvText(text);
  }

  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(params.buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { headers: [], rows: [] };

  const matrix: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const vals: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      vals[colNumber - 1] = cellToString(cell.value);
    });
    if (vals.some((v) => v && v.length > 0)) {
      matrix.push(vals);
    }
  });

  if (matrix.length === 0) return { headers: [], rows: [] };
  const headers = matrix[0]!.map((h, i) => h || `Column ${i + 1}`);
  const rows = matrix.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = vals[i] ?? "";
    });
    return obj;
  });
  return { headers, rows };
}

export function detectDefaultColumnMapping(headers: string[]): ColumnMappingConfig {
  const find = (re: RegExp) => headers.find((h) => re.test(h)) ?? "";
  return {
    dateCol: find(/date|dt|day|when|தேதி|तिथि/i) || (headers[0] ?? ""),
    itemCol:
      find(/item|desc|merchant|title|particular|payee|name/i) || (headers[1] ?? ""),
    amountCol:
      find(/amount|amt|value|total|debit|price|தொகை|राशि/i) || (headers[2] ?? ""),
    typeCol: find(/^type$|dr\/cr|direction|mode|kind/i),
    categoryCol: find(/cat|category|tag|வகை|श्रेणी/i),
    noteCol: find(/note|remark|memo/i),
  };
}

export function parseDateWithFormat(
  raw: string,
  format: ImportDateFormat
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Always accept unambiguous ISO YYYY-MM-DD in auto or ymd mode
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (iso && (format === "auto" || format === "ymd")) {
    const cand = `${iso[1]}-${iso[2]!.padStart(2, "0")}-${iso[3]!.padStart(2, "0")}`;
    return isoDateSchema.safeParse(cand).success ? cand : null;
  }

  const slash = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/.exec(trimmed);
  if (slash) {
    const p1 = Number(slash[1]);
    const p2 = Number(slash[2]);
    const year = slash[3]!.length === 2 ? 2000 + Number(slash[3]) : Number(slash[3]);

    let month: number;
    let day: number;
    if (format === "mdy") {
      month = p1;
      day = p2;
    } else if (format === "dmy" || format === "auto") {
      day = p1;
      month = p2;
    } else {
      return null;
    }

    const cand = `${String(year).padStart(4, "0")}-${String(month).padStart(
      2,
      "0"
    )}-${String(day).padStart(2, "0")}`;
    return isoDateSchema.safeParse(cand).success ? cand : null;
  }

  return null;
}

function parsePositiveAmountString(raw: string, currency: string): string | null {
  const clean = raw
    .replace(/[₹$€£,\s]/g, "")
    .replace(/^(?:inr|rs\.?)/i, "")
    .trim();
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(clean)) return null;
  try {
    return parseDecimalMoneyToMinor(clean, currency) > BigInt(0) ? clean : null;
  } catch {
    return null;
  }
}

export function prepareTabularImportRows({
  rows,
  mapping,
  dateFormat,
  existingTransactions,
  categories,
  merchantMappings,
  defaultCurrency = "INR",
  locale = "en",
}: {
  rows: Record<string, string>[];
  mapping: ColumnMappingConfig;
  dateFormat: ImportDateFormat;
  existingTransactions: LocalTransaction[];
  categories: LocalCategory[];
  merchantMappings: MerchantMappingRecord[];
  defaultCurrency?: string;
  locale?: AppLocale;
}): {
  ready: PreparedTabularRow[];
  duplicates: PreparedTabularRow[];
  needsReview: PreparedTabularRow[];
} {
  // Build deterministic fingerprint set of existing non-deleted transactions
  const seenKeys = new Set<string>();
  for (const tx of existingTransactions) {
    if (tx.deleted_at) continue;
    try {
      const minor = parseDecimalMoneyToMinor(
        String(tx.amount),
        tx.currency || defaultCurrency
      ).toString();
      seenKeys.add(`${tx.tx_date}|${minor}|${normalizeDuplicateItem(tx.item)}`);
    } catch {
      // Skip malformed historical rows cleanly
    }
  }

  const mappingByMerchant = new Map(
    merchantMappings.map((m) => [`${m.type}:${m.normalized_merchant}`, m.category_id])
  );
  const categoryLookup = new Map<string, LocalCategory>();
  for (const cat of categories) {
    categoryLookup.set(cat.name.toLowerCase(), cat);
    categoryLookup.set(resolveCategoryLabel(cat, locale).toLowerCase(), cat);
    if (cat.system_key) categoryLookup.set(cat.system_key.toLowerCase(), cat);
  }

  const ready: PreparedTabularRow[] = [];
  const duplicates: PreparedTabularRow[] = [];
  const needsReview: PreparedTabularRow[] = [];

  rows.forEach((rawRow, idx) => {
    const rawDate = mapping.dateCol ? (rawRow[mapping.dateCol] ?? "") : "";
    const rawItem = mapping.itemCol ? (rawRow[mapping.itemCol] ?? "") : "";
    const rawAmount = mapping.amountCol ? (rawRow[mapping.amountCol] ?? "") : "";
    const rawType = mapping.typeCol ? (rawRow[mapping.typeCol] ?? "") : "";
    const rawCategory = mapping.categoryCol ? (rawRow[mapping.categoryCol] ?? "") : "";
    const rawNote = mapping.noteCol ? (rawRow[mapping.noteCol] ?? "") : "";

    const txDate = parseDateWithFormat(rawDate, dateFormat);
    const amount = parsePositiveAmountString(rawAmount, defaultCurrency);
    const type: "income" | "expense" = /\b(income|credit|cr|salary|refund)\b/i.test(
      rawType
    )
      ? "income"
      : "expense";

    const cleanItem = rawItem.trim() || "Imported entry";
    const merchantKey = normalizeMerchantKey(cleanItem);

    let categoryId: string | null = null;
    if (rawCategory.trim()) {
      const matched = categoryLookup.get(rawCategory.trim().toLowerCase());
      if (matched) categoryId = matched.id;
    }
    if (!categoryId && merchantKey) {
      categoryId = mappingByMerchant.get(`${type}:${merchantKey}`) ?? null;
    }

    const baseRow: Omit<PreparedTabularRow, "status" | "reason"> = {
      rowIndex: idx + 1,
      rawDate,
      rawItem,
      rawAmount,
      rawType,
      rawCategory,
      rawNote,
      txDate,
      amount,
      type,
      item: cleanItem,
      note: rawNote.trim() || null,
      categoryId,
      merchantKey,
    };

    if (!txDate) {
      needsReview.push({
        ...baseRow,
        status: "needs_review",
        reason: "missing_or_invalid_date",
      });
      return;
    }

    if (!amount) {
      needsReview.push({
        ...baseRow,
        status: "needs_review",
        reason: "missing_or_invalid_amount",
      });
      return;
    }

    const minor = parseDecimalMoneyToMinor(amount, defaultCurrency).toString();
    const fp = `${txDate}|${minor}|${normalizeDuplicateItem(cleanItem)}`;
    if (seenKeys.has(fp)) {
      duplicates.push({
        ...baseRow,
        status: "duplicate",
        reason: "duplicate",
      });
      return;
    }

    seenKeys.add(fp);
    ready.push({
      ...baseRow,
      status: "ready",
      reason: null,
    });
  });

  return { ready, duplicates, needsReview };
}

export function buildImportTemplateCsv(): string {
  return [
    "Date,Item,Amount,Type,Category,Note",
    "2026-12-01,Morning Coffee,45.00,expense,Snacks,Team tea",
    "2026-12-01,Monthly Salary,45000.00,income,Salary/Income,Payroll",
    "2026-12-05,Groceries Mart,1250.50,expense,Groceries,Weekly provisions",
  ].join("\r\n");
}

export async function buildImportTemplateXlsx(): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Import Template");
  ws.addRow(["Date", "Item", "Amount", "Type", "Category", "Note"]);
  ws.addRow(["2026-12-01", "Morning Coffee", 45, "expense", "Snacks", "Team tea"]);
  ws.addRow([
    "2026-12-01",
    "Monthly Salary",
    45000,
    "income",
    "Salary/Income",
    "Payroll",
  ]);
  ws.addRow(["2026-12-05", "Groceries Mart", 1250.5, "expense", "Groceries", "Weekly"]);
  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}
