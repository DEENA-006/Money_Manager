import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";

export interface FrequentEntrySuggestion {
  key: string;
  label: string;
  amount: string;
  type: "income" | "expense";
  category_id: string | null;
  need_want: "need" | "want" | null;
  is_private: boolean;
  isShortcut: boolean;
  shortcutId?: string;
  count: number;
}

/**
 * Orders visible categories of a given type with most-frequently used first,
 * preserving sort_order as a tie-breaker.
 */
export function rankCategoriesByUsage(
  categories: LocalCategory[],
  transactions: LocalTransaction[],
  type: "income" | "expense"
): LocalCategory[] {
  const counts = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.deleted_at || tx.type !== type || !tx.category_id) continue;
    counts.set(tx.category_id, (counts.get(tx.category_id) ?? 0) + 1);
  }

  return categories
    .filter((c) => !c.is_hidden && c.type === type)
    .slice()
    .sort((a, b) => {
      const diff = (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0);
      if (diff !== 0) return diff;
      return a.sort_order - b.sort_order;
    });
}

/**
 * Returns user-created shortcuts first, followed by top learned frequent
 * (item + amount + category + type) pairs from transaction history.
 */
export function buildFrequentSuggestions(params: {
  shortcuts: LocalShortcut[];
  transactions: LocalTransaction[];
  maxLearned?: number;
}): FrequentEntrySuggestion[] {
  const { shortcuts, transactions, maxLearned = 6 } = params;

  const shortcutItems: FrequentEntrySuggestion[] = shortcuts
    .filter((s) => !s.deleted_at)
    .map((s) => ({
      key: `shortcut:${s.id}`,
      label: s.name,
      amount: String(s.amount),
      type: s.type,
      category_id: s.category_id,
      need_want: s.need_want,
      is_private: s.is_private,
      isShortcut: true,
      shortcutId: s.id,
      count: Number.MAX_SAFE_INTEGER,
    }));

  const shortcutFingerprints = new Set(
    shortcutItems.map(
      (s) =>
        `${s.type}|${s.category_id ?? ""}|${s.label.trim().toLowerCase()}|${s.amount}`
    )
  );

  const grouped = new Map<
    string,
    {
      label: string;
      amount: string;
      type: "income" | "expense";
      category_id: string | null;
      need_want: "need" | "want" | null;
      is_private: boolean;
      count: number;
      latestAt: string;
    }
  >();

  for (const tx of transactions) {
    if (tx.deleted_at || tx.type === "goal_transfer" || !tx.item?.trim()) continue;
    const label = tx.item.trim();
    const amountStr = String(tx.amount);
    const fp = `${tx.type}|${tx.category_id ?? ""}|${label.toLowerCase()}|${amountStr}`;
    if (shortcutFingerprints.has(fp)) continue;

    const existing = grouped.get(fp);
    if (existing) {
      existing.count += 1;
      if (tx.tx_at > existing.latestAt) {
        existing.latestAt = tx.tx_at;
      }
    } else {
      grouped.set(fp, {
        label,
        amount: amountStr,
        type: tx.type,
        category_id: tx.category_id,
        need_want: tx.need_want,
        is_private: tx.is_private,
        count: 1,
        latestAt: tx.tx_at,
      });
    }
  }

  const learned = [...grouped.entries()]
    .sort((a, b) => {
      const countDiff = b[1].count - a[1].count;
      if (countDiff !== 0) return countDiff;
      return b[1].latestAt.localeCompare(a[1].latestAt);
    })
    .slice(0, maxLearned)
    .map(([fp, entry]) => ({
      key: `learned:${fp}`,
      label: entry.label,
      amount: entry.amount,
      type: entry.type,
      category_id: entry.category_id,
      need_want: entry.need_want,
      is_private: entry.is_private,
      isShortcut: false,
      count: entry.count,
    }));

  return [...shortcutItems, ...learned];
}
