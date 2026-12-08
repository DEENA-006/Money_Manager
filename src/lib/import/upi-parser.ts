import type { AppLocale } from "@/config/app";
import type { LocalCategory } from "@/lib/offline/db";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import { parseSmartBarInput } from "@/lib/parser/smart-bar";
import { isoDateSchema } from "@/lib/validation/phase1";

export interface MerchantMappingRecord {
  id: string;
  user_id: string;
  normalized_merchant: string;
  category_id: string;
  type: "income" | "expense";
  updated_at: string;
}

export interface ParsedUpiBankEntry {
  rowIndex: number;
  rawLine: string;
  txDate: string | null;
  amount: string | null;
  type: "income" | "expense";
  merchant: string;
  merchantKey: string;
  categoryId: string | null;
  status: "ready" | "needs_review";
  reason: string | null;
  accepted: boolean;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export function normalizeMerchantKey(merchant: string): string {
  return merchant
    .toLowerCase()
    .replace(/\b(?:upi|ref|utr|txnid|txn|id|imps|neft|rtgs)\b[:\s#-]*[a-z0-9-]*/gi, " ")
    .replace(/@[a-z0-9.-]+/gi, " ")
    .replace(/[#*0-9-]{4,}/g, " ")
    .replace(/[^a-z0-9\u0B80-\u0BFF\u0900-\u097F\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function extractDateFromLine(line: string): string | null {
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(line);
  if (iso) {
    const candidate = `${iso[1]}-${iso[2]}-${iso[3]}`;
    if (isoDateSchema.safeParse(candidate).success) return candidate;
  }

  const dmy = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/.exec(line);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3]!.length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    const candidate = `${String(year).padStart(4, "0")}-${String(month).padStart(
      2,
      "0"
    )}-${String(day).padStart(2, "0")}`;
    if (isoDateSchema.safeParse(candidate).success) return candidate;
  }

  const dMonY = /\b(\d{1,2})[\s-]([a-zA-Z]{3,4})[\s-](\d{2,4})\b/.exec(line);
  if (dMonY) {
    const day = Number(dMonY[1]);
    const month = MONTH_MAP[dMonY[2]!.toLowerCase()];
    const year = dMonY[3]!.length === 2 ? 2000 + Number(dMonY[3]) : Number(dMonY[3]);
    if (month) {
      const candidate = `${String(year).padStart(4, "0")}-${String(month).padStart(
        2,
        "0"
      )}-${String(day).padStart(2, "0")}`;
      if (isoDateSchema.safeParse(candidate).success) return candidate;
    }
  }

  return null;
}

function cleanMerchantSegment(line: string, dateMatch?: string): string {
  let working = dateMatch ? line.replace(dateMatch, " ") : line;
  working = working
    .replace(/(?:rs\.?|inr|₹|\$|€|£)\s*\d[\d,]*(?:\.\d{1,2})?/gi, " ")
    .replace(/\b\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?\b/g, " ")
    .replace(/\b\d+(?:\.\d{1,2})\b/g, " ")
    .replace(
      /\b(?:debited|credited|paid|sent|received|from|to|via|by|on|at|a\/c|acct|account|upi|ref|utr|neft|imps|rtgs|balance|bal|avl)\b/gi,
      " "
    )
    .replace(/\b[a-z0-9._-]+@[a-z0-9.-]+\b/gi, (m) => m.split("@")[0] ?? " ")
    .replace(/[|,;\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return working.slice(0, 120);
}

/**
 * Parses pasted UPI/bank statement lines or statement CSV lines into structured review rows.
 * Never invents missing dates or amounts: ambiguous/incomplete lines are flagged as 'needs_review'.
 */
export function parseUpiBankHistoryText({
  rawText,
  categories,
  merchantMappings,
  todayDate,
  locale,
  currency = "INR",
}: {
  rawText: string;
  categories: LocalCategory[];
  merchantMappings: MerchantMappingRecord[];
  todayDate: string;
  locale: AppLocale;
  currency?: string;
}): ParsedUpiBankEntry[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^(date|txn\s*date|sl\.?\s*no)[,\t|]/i.test(l));

  const mappingMap = new Map(
    merchantMappings.map((m) => [`${m.type}:${m.normalized_merchant}`, m.category_id])
  );

  return lines.map((line, idx) => {
    const txDate = extractDateFromLine(line);

    const creditSignal =
      /\b(credited|received|credit|cr|deposit|salary|refund)\b/i.test(line);
    const debitSignal =
      /\b(debited|paid|debit|dr|sent|spent|purchase|withdrawal)\b/i.test(line);
    const type: "income" | "expense" =
      creditSignal && !debitSignal ? "income" : "expense";

    // Extract money amount tokens carefully (avoid balance-after-txn when multiple exist)
    const strippedDate = txDate
      ? line.replace(/\b\d{1,4}[-/][a-zA-Z0-9-]+[-/]\d{2,4}\b/g, " ")
      : line;
    const explicitCurrMatches = [
      ...strippedDate.matchAll(
        /(?:rs\.?|inr|₹|\$)\s*(\d{1,9}(?:,\d{2,3})*(?:\.\d{1,2})?)/gi
      ),
    ];
    const csvNumericMatches =
      explicitCurrMatches.length > 0
        ? explicitCurrMatches
        : [
            ...strippedDate.matchAll(
              /(?:^|[\s,|])(\d{1,9}(?:,\d{2,3})*\.\d{1,2})(?=$|[\s,|])/g
            ),
          ];

    let amount: string | null = null;
    if (csvNumericMatches.length >= 1) {
      const candidateRaw = csvNumericMatches[0]![1]!.replace(/,/g, "");
      try {
        if (parseDecimalMoneyToMinor(candidateRaw, currency) > BigInt(0)) {
          amount = candidateRaw;
        }
      } catch {
        amount = null;
      }
    }

    const merchantRaw = cleanMerchantSegment(line);
    const merchant =
      merchantRaw || (type === "income" ? "Bank Credit" : "Bank Payment");
    const merchantKey = normalizeMerchantKey(merchant);

    // 1. Check remembered merchant->category mapping first
    let categoryId = (merchantKey && mappingMap.get(`${type}:${merchantKey}`)) || null;

    // 2. Fallback to Smart Bar keyword heuristic matching on merchant/line
    if (!categoryId) {
      const parsed = parseSmartBarInput(
        `${merchant} ${amount ?? ""}`,
        categories,
        todayDate,
        locale
      );
      if (parsed.categoryId && parsed.type === type) {
        categoryId = parsed.categoryId;
      }
    }

    const reason = !txDate ? "missing_date" : !amount ? "missing_amount" : null;

    return {
      rowIndex: idx + 1,
      rawLine: line,
      txDate,
      amount,
      type,
      merchant,
      merchantKey,
      categoryId,
      status: reason ? "needs_review" : "ready",
      reason,
      accepted: reason === null,
    };
  });
}
