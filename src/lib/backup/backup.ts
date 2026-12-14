import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";
import { normalizeDuplicateItem } from "@/lib/offline/sync";
import type { AppLocale } from "@/config/app";
import { backupPayloadSchema } from "@/lib/validation/phase6";
import { z } from "@/lib/validation/zod";

export const BACKUP_RETENTION_LIMIT = 4;

export type WorkspaceBackupPayload = z.infer<typeof backupPayloadSchema>;

export function buildWorkspaceBackupJson(params: {
  currency: string;
  categories: LocalCategory[];
  transactions: LocalTransaction[];
  shortcuts: LocalShortcut[];
  budgets: BudgetRecord[];
  goals: SavingsGoalRecord[];
}): WorkspaceBackupPayload {
  const catNameById = new Map(params.categories.map((c) => [c.id, c.name]));

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    currency: params.currency,
    categories: params.categories.map((c) => ({
      id: c.id,
      system_key: c.system_key,
      name: c.name,
      is_custom_name: c.is_custom_name,
      icon: c.icon,
      type: c.type,
      is_hidden: c.is_hidden,
      sort_order: c.sort_order,
    })),
    transactions: params.transactions
      .filter((tx) => !tx.deleted_at)
      .map((tx) => ({
        id: tx.id,
        type: tx.type,
        amount: String(tx.amount),
        currency: tx.currency || params.currency,
        category_id: tx.category_id,
        category_name: tx.category_id
          ? (catNameById.get(tx.category_id) ?? null)
          : null,
        goal_id: tx.goal_id ?? null,
        item: tx.item,
        note: tx.note,
        tx_date: tx.tx_date,
        tx_at: tx.tx_at,
        need_want: tx.need_want,
        is_private: tx.is_private,
        source: tx.source,
      })),
    shortcuts: params.shortcuts
      .filter((s) => !s.deleted_at)
      .map((s) => ({
        id: s.id,
        name: s.name,
        amount: String(s.amount),
        category_id: s.category_id,
        type: s.type,
        need_want: s.need_want,
        is_private: s.is_private,
      })),
    budgets: params.budgets.map((b) => ({
      id: b.id,
      category_id: b.category_id,
      amount: String(b.amount),
      period: "monthly",
      alert_80_enabled: b.alert_80_enabled,
      alert_100_enabled: b.alert_100_enabled,
      is_private: b.is_private,
    })),
    goals: params.goals
      .filter((g) => !g.is_archived)
      .map((g) => ({
        id: g.id,
        name: g.name,
        goal_type: g.goal_type,
        target_amount: String(g.target_amount),
        current_amount: String(g.current_amount),
        target_date: g.target_date,
        leftover_split_pct: Number(g.leftover_split_pct ?? 0),
        is_private: g.is_private,
      })),
  };
}

export async function generateWorkspaceBackupExcelBuffer(params: {
  backup: WorkspaceBackupPayload;
  categories: LocalCategory[];
  locale?: AppLocale;
}): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const catMap = new Map(params.categories.map((c) => [c.id, c]));
  const locale = params.locale ?? "en";

  const txSheet = wb.addWorksheet("Transactions");
  txSheet.addRow([
    "Date",
    "Type",
    "Amount",
    "Currency",
    "Category",
    "Item",
    "Note",
    "Need/Want",
    "Private",
  ]);
  for (const tx of params.backup.transactions) {
    const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
    txSheet.addRow([
      tx.tx_date,
      tx.type,
      Number(tx.amount),
      tx.currency || params.backup.currency,
      tx.category_name || (cat ? resolveCategoryLabel(cat, locale) : "Others"),
      tx.item ?? "",
      tx.note ?? "",
      tx.need_want ?? "",
      tx.is_private ? "yes" : "no",
    ]);
  }

  const catSheet = wb.addWorksheet("Categories");
  catSheet.addRow(["Name", "Type", "System Key", "Hidden"]);
  for (const cat of params.backup.categories) {
    catSheet.addRow([
      cat.name,
      cat.type,
      cat.system_key ?? "",
      cat.is_hidden ? "yes" : "no",
    ]);
  }

  const budgetSheet = wb.addWorksheet("Budgets");
  budgetSheet.addRow(["Category", "Amount", "Period", "Private"]);
  for (const b of params.backup.budgets) {
    const cat = b.category_id ? catMap.get(b.category_id) : undefined;
    budgetSheet.addRow([
      cat ? resolveCategoryLabel(cat, locale) : "Overall",
      Number(b.amount),
      b.period,
      b.is_private ? "yes" : "no",
    ]);
  }

  const goalSheet = wb.addWorksheet("Goals");
  goalSheet.addRow(["Name", "Type", "Target", "Saved", "Target Date", "Private"]);
  for (const g of params.backup.goals) {
    goalSheet.addRow([
      g.name,
      g.goal_type,
      Number(g.target_amount),
      Number(g.current_amount),
      g.target_date ?? "",
      g.is_private ? "yes" : "no",
    ]);
  }

  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

export interface BackupRestorePreview {
  categoriesToAddCount: number;
  transactionsToAddCount: number;
  transactionsDuplicatesCount: number;
  shortcutsToAddCount: number;
  goalsToAddCount: number;
  budgetsToAddCount: number;
  newCategories: WorkspaceBackupPayload["categories"];
  newTransactions: WorkspaceBackupPayload["transactions"];
  newShortcuts: WorkspaceBackupPayload["shortcuts"];
  newGoals: WorkspaceBackupPayload["goals"];
  newBudgets: WorkspaceBackupPayload["budgets"];
}

/**
 * Compares backup contents against existing workspace state so restoring NEVER creates duplicates.
 */
export function prepareBackupRestorePreview(params: {
  backup: WorkspaceBackupPayload;
  existingTransactions: LocalTransaction[];
  existingCategories: LocalCategory[];
  existingShortcuts: LocalShortcut[];
  existingGoals: SavingsGoalRecord[];
  existingBudgets: BudgetRecord[];
  currency: string;
}): BackupRestorePreview {
  const seenTxKeys = new Set<string>();
  const seenTxIds = new Set<string>();
  for (const tx of params.existingTransactions) {
    if (tx.deleted_at) continue;
    seenTxIds.add(tx.id);
    try {
      const minor = parseDecimalMoneyToMinor(
        String(tx.amount),
        tx.currency || params.currency
      ).toString();
      seenTxKeys.add(`${tx.tx_date}|${minor}|${normalizeDuplicateItem(tx.item)}`);
    } catch {
      // Ignore malformed historical row
    }
  }

  const seenCatKeys = new Set<string>();
  for (const c of params.existingCategories) {
    seenCatKeys.add(`${c.type}:${c.name.trim().toLowerCase()}`);
    if (c.system_key) seenCatKeys.add(`sys:${c.system_key.toLowerCase()}`);
  }
  const newCategories = params.backup.categories.filter((c) => {
    if (c.system_key && seenCatKeys.has(`sys:${c.system_key.toLowerCase()}`)) {
      return false;
    }
    const key = `${c.type}:${c.name.trim().toLowerCase()}`;
    if (seenCatKeys.has(key)) return false;
    seenCatKeys.add(key);
    return true;
  });

  const newTransactions: WorkspaceBackupPayload["transactions"] = [];
  let transactionsDuplicatesCount = 0;

  for (const tx of params.backup.transactions) {
    if (tx.id && seenTxIds.has(tx.id)) {
      transactionsDuplicatesCount += 1;
      continue;
    }
    try {
      const minor = parseDecimalMoneyToMinor(
        tx.amount,
        tx.currency || params.currency
      ).toString();
      const fp = `${tx.tx_date}|${minor}|${normalizeDuplicateItem(tx.item)}`;
      if (seenTxKeys.has(fp)) {
        transactionsDuplicatesCount += 1;
        continue;
      }
      seenTxKeys.add(fp);
      if (tx.id) seenTxIds.add(tx.id);
      newTransactions.push(tx);
    } catch {
      transactionsDuplicatesCount += 1;
    }
  }

  const seenShortcutKeys = new Set(
    params.existingShortcuts
      .filter((s) => !s.deleted_at)
      .map((s) => `${s.type}:${s.name.trim().toLowerCase()}`)
  );
  const newShortcuts = params.backup.shortcuts.filter((s) => {
    const k = `${s.type}:${s.name.trim().toLowerCase()}`;
    if (seenShortcutKeys.has(k)) return false;
    seenShortcutKeys.add(k);
    return true;
  });

  const seenGoalKeys = new Set(
    params.existingGoals
      .filter((g) => !g.is_archived)
      .map((g) => g.name.trim().toLowerCase())
  );
  const newGoals = params.backup.goals.filter((g) => {
    const k = g.name.trim().toLowerCase();
    if (seenGoalKeys.has(k)) return false;
    seenGoalKeys.add(k);
    return true;
  });

  const seenBudgetKeys = new Set(
    params.existingBudgets.map(
      (b) => `${b.period}:${b.category_id ?? "overall"}:${b.household_id ?? "personal"}`
    )
  );
  const newBudgets = params.backup.budgets.filter((b) => {
    const k = `${b.period}:${b.category_id ?? "overall"}:personal`;
    if (seenBudgetKeys.has(k)) return false;
    seenBudgetKeys.add(k);
    return true;
  });

  return {
    categoriesToAddCount: newCategories.length,
    transactionsToAddCount: newTransactions.length,
    transactionsDuplicatesCount,
    shortcutsToAddCount: newShortcuts.length,
    goalsToAddCount: newGoals.length,
    budgetsToAddCount: newBudgets.length,
    newCategories,
    newTransactions,
    newShortcuts,
    newGoals,
    newBudgets,
  };
}

function cellText(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === "object" && "result" in (val as Record<string, unknown>)) {
    return cellText((val as Record<string, unknown>).result);
  }
  return String(val).trim();
}

export async function parseWorkspaceBackupFile(params: {
  fileName: string;
  buffer: ArrayBuffer;
  defaultCurrency?: string;
}): Promise<WorkspaceBackupPayload> {
  const lower = params.fileName.toLowerCase();
  if (lower.endsWith(".json")) {
    const text = new TextDecoder("utf-8").decode(new Uint8Array(params.buffer));
    const parsed = backupPayloadSchema.safeParse(JSON.parse(text));
    if (!parsed.success) {
      throw new Error("invalid_backup_json");
    }
    return parsed.data;
  }

  if (lower.endsWith(".xlsx")) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(params.buffer);

    const categories: WorkspaceBackupPayload["categories"] = [];
    const catSheet = wb.getWorksheet("Categories");
    catSheet?.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const name = cellText(row.getCell(1).value);
      const type = cellText(row.getCell(2).value) === "income" ? "income" : "expense";
      const systemKey = cellText(row.getCell(3).value) || null;
      const hidden = cellText(row.getCell(4).value).toLowerCase() === "yes";
      if (name) {
        categories.push({
          name,
          type,
          system_key: systemKey,
          is_custom_name: !systemKey,
          icon: "tag",
          is_hidden: hidden,
          sort_order: rowNumber * 10,
        });
      }
    });

    const transactions: WorkspaceBackupPayload["transactions"] = [];
    const txSheet = wb.getWorksheet("Transactions");
    txSheet?.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const txDate = cellText(row.getCell(1).value);
      const rawType = cellText(row.getCell(2).value);
      const type =
        rawType === "income" || rawType === "goal_transfer" ? rawType : "expense";
      const amount = cellText(row.getCell(3).value);
      const currency =
        cellText(row.getCell(4).value) || params.defaultCurrency || "INR";
      const catName = cellText(row.getCell(5).value) || null;
      const item = cellText(row.getCell(6).value) || null;
      const note = cellText(row.getCell(7).value) || null;
      const needWantRaw = cellText(row.getCell(8).value);
      const need_want =
        needWantRaw === "need" || needWantRaw === "want" ? needWantRaw : null;
      const is_private = cellText(row.getCell(9).value).toLowerCase() === "yes";
      if (/^\d{4}-\d{2}-\d{2}$/.test(txDate) && /^\d+(?:\.\d{1,2})?$/.test(amount)) {
        transactions.push({
          tx_date: txDate,
          type,
          amount,
          currency,
          category_id: null,
          category_name: catName,
          goal_id: null,
          item,
          note,
          need_want,
          is_private,
          source: "import",
        });
      }
    });

    const parsed = backupPayloadSchema.safeParse({
      version: 1,
      currency: params.defaultCurrency || "INR",
      categories,
      transactions,
      shortcuts: [],
      budgets: [],
      goals: [],
    });
    if (!parsed.success) {
      throw new Error("invalid_backup_xlsx");
    }
    return parsed.data;
  }

  throw new Error("unsupported_backup_extension");
}
