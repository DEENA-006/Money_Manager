import type { SupabaseClient } from "@supabase/supabase-js";
import {
  localDateTimeToUtcIso,
  getLocalDateKeyInTimezone,
} from "@/lib/datetime/timezone";
import {
  computeDueOccurrences,
  type RecurringFrequency,
} from "@/lib/recurring/schedule";

export interface RecurringRuleRow {
  id: string;
  user_id: string;
  household_id: string | null;
  type: "income" | "expense";
  amount: string;
  currency: string;
  category_id: string | null;
  item: string | null;
  note: string | null;
  need_want: "need" | "want" | null;
  is_private: boolean;
  frequency: RecurringFrequency;
  day_of_month: number | null;
  start_date: string;
  end_date: string | null;
  next_run_date: string | null;
  last_generated_date: string | null;
  is_paused: boolean;
}

export async function materializeDueRecurringRulesForUser(
  supabase: SupabaseClient,
  userId: string,
  userTimezone: string,
  referenceUtc: Date = new Date()
): Promise<{ createdCount: number }> {
  const todayInTz = getLocalDateKeyInTimezone(referenceUtc, userTimezone);

  const { data: rules, error: rulesError } = await supabase
    .from("recurring_rules")
    .select("*")
    .eq("user_id", userId)
    .eq("is_paused", false);

  if (rulesError || !rules || rules.length === 0) {
    return { createdCount: 0 };
  }

  let createdCount = 0;

  for (const rule of rules as RecurringRuleRow[]) {
    const { dueDates, nextRunDate } = computeDueOccurrences(rule, todayInTz);
    if (dueDates.length === 0) {
      if (rule.next_run_date !== nextRunDate) {
        await supabase
          .from("recurring_rules")
          .update({ next_run_date: nextRunDate })
          .eq("id", rule.id)
          .eq("user_id", userId);
      }
      continue;
    }

    // Check existing occurrences for idempotency before inserting
    const { data: existingRows } = await supabase
      .from("transactions")
      .select("tx_date")
      .eq("recurring_rule_id", rule.id)
      .in("tx_date", dueDates);

    const existingDates = new Set(
      (existingRows ?? []).map((r: { tx_date: string }) => r.tx_date)
    );
    const missingDates = dueDates.filter((d) => !existingDates.has(d));

    if (missingDates.length > 0) {
      const inserts = missingDates.map((dueDate) => ({
        user_id: userId,
        household_id: rule.household_id,
        category_id: rule.category_id,
        type: rule.type,
        amount: rule.amount,
        currency: rule.currency,
        item: rule.item,
        note: rule.note,
        tx_date: dueDate,
        tx_at: localDateTimeToUtcIso(dueDate, "09:00", userTimezone),
        need_want: rule.type === "expense" ? rule.need_want : null,
        is_private: rule.is_private,
        source: "recurring" as const,
        recurring_rule_id: rule.id,
      }));

      // Insert row by row or batch, ignoring unique index conflicts if concurrent job raced
      for (const row of inserts) {
        const { error: insertError } = await supabase.from("transactions").insert(row);
        if (!insertError) {
          createdCount += 1;
        }
      }
    }

    const latestGenerated = dueDates[dueDates.length - 1];
    await supabase
      .from("recurring_rules")
      .update({
        last_generated_date: latestGenerated,
        next_run_date: nextRunDate,
      })
      .eq("id", rule.id)
      .eq("user_id", userId);
  }

  return { createdCount };
}
