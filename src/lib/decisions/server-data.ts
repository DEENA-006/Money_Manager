import type { SupabaseClient } from "@supabase/supabase-js";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { fetchBootstrapServerSummaries } from "@/lib/analytics/server-summary";
import type {
  LocalCategory,
  LocalSettings,
  LocalShortcut,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import type {
  BillDueRecord,
  BudgetRecord,
  LoanRateChangeRecord,
  LoanRecord,
  Phase4WorkspaceBundle,
  PlannedExpenseRecord,
  SavingsGoalRecord,
  UnusualAlertRecord,
} from "@/lib/decisions/types";

export function attachRateChangesToLoans(
  loans: LoanRecord[],
  rateChanges: LoanRateChangeRecord[]
): LoanRecord[] {
  const byLoan = new Map<string, LoanRateChangeRecord[]>();
  for (const rc of rateChanges) {
    const arr = byLoan.get(rc.loan_id) ?? [];
    arr.push(rc);
    byLoan.set(rc.loan_id, arr);
  }
  return loans.map((loan) => ({
    ...loan,
    rate_changes: (byLoan.get(loan.id) ?? []).sort((a, b) =>
      b.effective_date === a.effective_date
        ? b.created_at.localeCompare(a.created_at)
        : b.effective_date.localeCompare(a.effective_date)
    ),
  }));
}

export async function fetchPhase4WorkspaceBundle(
  supabase: SupabaseClient,
  userId: string
): Promise<Phase4WorkspaceBundle> {
  const [
    budgetsRes,
    goalsRes,
    plannedRes,
    loansRes,
    rateChangesRes,
    billsRes,
    alertsRes,
  ] = await Promise.all([
    supabase
      .from("budgets")
      .select("*")
      .eq("period", "monthly")
      .order("created_at", { ascending: true }),
    supabase
      .from("savings_goals")
      .select("*")
      .eq("is_archived", false)
      .order("created_at", { ascending: true }),
    supabase
      .from("planned_expenses")
      .select("*")
      .eq("user_id", userId)
      .order("planned_date", { ascending: true }),
    supabase
      .from("loans")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("loan_rate_changes")
      .select("*")
      .eq("user_id", userId)
      .order("effective_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("bills_dues")
      .select("*")
      .eq("user_id", userId)
      .order("due_date", { ascending: true }),
    supabase
      .from("unusual_alerts")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const rawLoans = (loansRes.data ?? []) as LoanRecord[];
  const rawRateChanges = (rateChangesRes.data ?? []) as LoanRateChangeRecord[];

  return {
    budgets: (budgetsRes.data ?? []) as BudgetRecord[],
    goals: (goalsRes.data ?? []) as SavingsGoalRecord[],
    plannedExpenses: (plannedRes.data ?? []) as PlannedExpenseRecord[],
    loans: attachRateChangesToLoans(rawLoans, rawRateChanges),
    billsDues: (billsRes.data ?? []) as BillDueRecord[],
    unusualAlerts: (alertsRes.data ?? []) as UnusualAlertRecord[],
  };
}

export async function loadDecisionWorkspaceProps(
  supabase: SupabaseClient | null,
  userId: string,
  settings: LocalSettings | null
): Promise<{
  todayDate: string;
  initialTransactions: LocalTransaction[];
  initialCategories: LocalCategory[];
  initialShortcuts: LocalShortcut[];
  initialSummaries: LocalSummaryCache | null;
  initialDecisions: Phase4WorkspaceBundle;
}> {
  const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const todayDate = getLocalDateKeyInTimezone(new Date(), timezone);

  if (!supabase) {
    return {
      todayDate,
      initialTransactions: [],
      initialCategories: [],
      initialShortcuts: [],
      initialSummaries: null,
      initialDecisions: {
        budgets: [],
        goals: [],
        plannedExpenses: [],
        loans: [],
        billsDues: [],
      },
    };
  }

  const [catsRes, scRes, txRes, summaries, decisions] = await Promise.all([
    supabase
      .from("categories")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("shortcuts")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true }),
    supabase
      .from("transactions")
      .select("*")
      .is("deleted_at", null)
      .order("tx_date", { ascending: false })
      .order("tx_at", { ascending: false })
      .limit(200),
    fetchBootstrapServerSummaries(supabase, userId, todayDate),
    fetchPhase4WorkspaceBundle(supabase, userId),
  ]);

  return {
    todayDate,
    initialTransactions: (txRes.data ?? []) as LocalTransaction[],
    initialCategories: (catsRes.data ?? []) as LocalCategory[],
    initialShortcuts: (scRes.data ?? []) as LocalShortcut[],
    initialSummaries: summaries,
    initialDecisions: decisions,
  };
}
