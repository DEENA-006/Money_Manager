import type { SupabaseClient } from "@supabase/supabase-js";
import { APP_CONFIG } from "@/config/app";
import { localDateTimeToUtcIso } from "@/lib/datetime/timezone";
import { addDaysIso } from "@/lib/recurring/schedule";
import {
  getPeriodBounds,
  shiftMonthKey,
  type PeriodMode,
  type WeekStartDay,
} from "@/lib/dashboard/aggregations";
import type {
  LocalSummaryCache,
  LocalTransaction,
  SqlCategoryBucket,
  SqlCategoryMonthlyRow,
  SqlDailySummaryRow,
  SqlMonthlySummaryRow,
  SqlWeeklySummaryRow,
} from "@/lib/offline/db";

function toMoneyString(val: unknown): string {
  if (val === null || val === undefined) return "0.00";
  return String(val);
}

function normalizeBuckets(raw: unknown): SqlCategoryBucket[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const obj = (item ?? {}) as Record<string, unknown>;
    return {
      category_id:
        typeof obj.category_id === "string" && obj.category_id.length > 0
          ? obj.category_id
          : null,
      total_in: toMoneyString(obj.total_in),
      total_out: toMoneyString(obj.total_out),
      balance: toMoneyString(obj.balance),
      count: Number(obj.count ?? 0),
    };
  });
}

function normalizeDailyRow(row: Record<string, unknown>): SqlDailySummaryRow {
  return {
    period_date: String(row.period_date),
    month_key: String(row.month_key),
    total_in: toMoneyString(row.total_in),
    total_out: toMoneyString(row.total_out),
    balance: toMoneyString(row.balance),
    count: Number(row.count ?? 0),
    needs_total: toMoneyString(row.needs_total),
    wants_total: toMoneyString(row.wants_total),
    untagged_spend: toMoneyString(row.untagged_spend),
    category_totals: normalizeBuckets(row.category_totals),
  };
}

function normalizeWeeklyRow(row: Record<string, unknown>): SqlWeeklySummaryRow {
  return {
    week_start: String(row.week_start),
    week_end: String(row.week_end),
    total_in: toMoneyString(row.total_in),
    total_out: toMoneyString(row.total_out),
    balance: toMoneyString(row.balance),
    count: Number(row.count ?? 0),
    needs_total: toMoneyString(row.needs_total),
    wants_total: toMoneyString(row.wants_total),
    untagged_spend: toMoneyString(row.untagged_spend),
    category_totals: normalizeBuckets(row.category_totals),
  };
}

function normalizeMonthlyRow(row: Record<string, unknown>): SqlMonthlySummaryRow {
  return {
    month_key: String(row.month_key),
    month_start: String(row.month_start),
    total_in: toMoneyString(row.total_in),
    total_out: toMoneyString(row.total_out),
    balance: toMoneyString(row.balance),
    count: Number(row.count ?? 0),
    needs_total: toMoneyString(row.needs_total),
    wants_total: toMoneyString(row.wants_total),
    untagged_spend: toMoneyString(row.untagged_spend),
    category_totals: normalizeBuckets(row.category_totals),
  };
}

function normalizeCategoryMonthlyRow(
  row: Record<string, unknown>
): SqlCategoryMonthlyRow {
  return {
    month_key: String(row.month_key),
    category_id:
      typeof row.category_id === "string" && row.category_id.length > 0
        ? row.category_id
        : null,
    total_in: toMoneyString(row.total_in),
    total_out: toMoneyString(row.total_out),
    balance: toMoneyString(row.balance),
    count: Number(row.count ?? 0),
    needs_total: toMoneyString(row.needs_total),
    wants_total: toMoneyString(row.wants_total),
    untagged_spend: toMoneyString(row.untagged_spend),
    category_totals: normalizeBuckets(row.category_totals),
  };
}

/**
 * Loads uncapped server SQL view summaries for Dashboard & Analytics bootstrap/SSR.
 * Returns null gracefully if migration 0006 has not been applied yet.
 */
export async function fetchBootstrapServerSummaries(
  supabase: SupabaseClient,
  userId: string,
  todayDate: string
): Promise<LocalSummaryCache | null> {
  const dailyCutoff = addDaysIso(todayDate, -400);

  const [dailyRes, weeklyRes, monthlyRes, catMonthlyRes] = await Promise.all([
    supabase
      .from("vw_daily_summary")
      .select("*")
      .gte("period_date", dailyCutoff)
      .order("period_date", { ascending: false })
      .limit(450),
    supabase
      .from("vw_weekly_summary")
      .select("*")
      .order("week_start", { ascending: false })
      .limit(104),
    supabase
      .from("vw_monthly_summary")
      .select("*")
      .order("month_key", { ascending: false })
      .limit(60),
    supabase
      .from("vw_category_monthly")
      .select("*")
      .order("month_key", { ascending: false })
      .limit(400),
  ]);

  if (dailyRes.error || weeklyRes.error || monthlyRes.error || catMonthlyRes.error) {
    return null;
  }

  return {
    user_id: userId,
    daily: ((dailyRes.data ?? []) as Record<string, unknown>[]).map(normalizeDailyRow),
    weekly: ((weeklyRes.data ?? []) as Record<string, unknown>[]).map(
      normalizeWeeklyRow
    ),
    monthly: ((monthlyRes.data ?? []) as Record<string, unknown>[]).map(
      normalizeMonthlyRow
    ),
    categoryMonthly: ((catMonthlyRes.data ?? []) as Record<string, unknown>[]).map(
      normalizeCategoryMonthlyRow
    ),
    updated_at: new Date().toISOString(),
  };
}

export interface PeriodTransactionsWindowResult {
  transactions: LocalTransaction[];
}

export async function fetchPeriodTransactionsWindow(
  supabase: SupabaseClient,
  options: {
    timezone?: string;
    startDate: string;
    endDate: string;
    limit?: number;
    memberUuid?: string | null;
  }
): Promise<LocalTransaction[]> {
  const tz = options.timezone ?? APP_CONFIG.defaultTimezone;
  const startUtcIso = localDateTimeToUtcIso(options.startDate, "00:00:00", tz);
  const endExclusiveUtcIso = localDateTimeToUtcIso(
    addDaysIso(options.endDate, 1),
    "00:00:00",
    tz
  );

  let q = supabase
    .from("transactions")
    .select("*")
    .is("deleted_at", null)
    .gte("tx_at", startUtcIso)
    .lt("tx_at", endExclusiveUtcIso)
    .order("tx_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 50);

  if (options.memberUuid) {
    q = q.eq("user_id", options.memberUuid);
  }

  const { data, error } = await q;

  if (error || !data) {
    return [];
  }

  return data as LocalTransaction[];
}

export interface AnalyticsPeriodApiPayload {
  summary: {
    periodStart: string;
    periodEnd: string;
    totalIn: string;
    totalOut: string;
    balance: string;
    count: number;
    needsTotal: string;
    wantsTotal: string;
    untaggedSpend: string;
    categoryTotals: SqlCategoryBucket[];
  } | null;
  prevSummary: {
    totalIn: string;
    totalOut: string;
    balance: string;
    count: number;
  } | null;
  dailyRows: SqlDailySummaryRow[];
  weeklyRows: SqlWeeklySummaryRow[];
  monthlyRows: SqlMonthlySummaryRow[];
  periodTransactions: LocalTransaction[];
}

export async function fetchAnalyticsPeriodPayload(
  supabase: SupabaseClient,
  options: {
    mode: PeriodMode;
    anchorDate: string;
    timezone: string;
    weekStartDay: WeekStartDay;
    memberUuid?: string | null;
  }
): Promise<AnalyticsPeriodApiPayload | null> {
  const bounds = getPeriodBounds(
    options.mode,
    options.anchorDate,
    options.weekStartDay
  );
  const trendStartMonth = shiftMonthKey(bounds.monthKey, -6);
  const memberUuid = options.memberUuid ?? null;

  const [curRpc, prevRpc, dailyRes, weeklyRes, monthlyRes, periodTransactions] =
    await Promise.all([
      memberUuid
        ? supabase.rpc("fn_period_summary_member", {
            p_start_date: bounds.startDate,
            p_end_date: bounds.endDate,
            p_member_id: memberUuid,
          })
        : supabase.rpc("fn_period_summary", {
            p_start_date: bounds.startDate,
            p_end_date: bounds.endDate,
          }),
      memberUuid
        ? supabase.rpc("fn_period_summary_member", {
            p_start_date: bounds.prevStartDate,
            p_end_date: bounds.prevEndDate,
            p_member_id: memberUuid,
          })
        : supabase.rpc("fn_period_summary", {
            p_start_date: bounds.prevStartDate,
            p_end_date: bounds.prevEndDate,
          }),
      memberUuid
        ? supabase.rpc("fn_member_daily_series", {
            p_start_date: bounds.startDate,
            p_end_date: bounds.endDate,
            p_member_id: memberUuid,
          })
        : supabase
            .from("vw_daily_summary")
            .select("*")
            .gte("period_date", bounds.startDate)
            .lte("period_date", bounds.endDate)
            .order("period_date", { ascending: true }),
      memberUuid
        ? Promise.resolve({ data: [], error: null })
        : supabase
            .from("vw_weekly_summary")
            .select("*")
            .in("week_start", [bounds.weekStart, bounds.prevWeekStart]),
      memberUuid
        ? supabase.rpc("fn_member_monthly_series", {
            p_start_month: trendStartMonth,
            p_end_month: bounds.monthKey,
            p_member_id: memberUuid,
          })
        : supabase
            .from("vw_monthly_summary")
            .select("*")
            .gte("month_key", trendStartMonth)
            .lte("month_key", bounds.monthKey)
            .order("month_key", { ascending: true }),
      fetchPeriodTransactionsWindow(supabase, {
        timezone: options.timezone,
        startDate: bounds.startDate,
        endDate: bounds.endDate,
        limit: options.mode === "day" ? 100 : 12,
        memberUuid,
      }),
    ]);

  if (curRpc.error || prevRpc.error || dailyRes.error || monthlyRes.error) {
    return null;
  }

  const curRow = Array.isArray(curRpc.data)
    ? ((curRpc.data[0] ?? null) as Record<string, unknown> | null)
    : ((curRpc.data ?? null) as Record<string, unknown> | null);
  const prevRow = Array.isArray(prevRpc.data)
    ? ((prevRpc.data[0] ?? null) as Record<string, unknown> | null)
    : ((prevRpc.data ?? null) as Record<string, unknown> | null);

  return {
    summary: curRow
      ? {
          periodStart: bounds.startDate,
          periodEnd: bounds.endDate,
          totalIn: toMoneyString(curRow.total_in),
          totalOut: toMoneyString(curRow.total_out),
          balance: toMoneyString(curRow.balance),
          count: Number(curRow.count ?? 0),
          needsTotal: toMoneyString(curRow.needs_total),
          wantsTotal: toMoneyString(curRow.wants_total),
          untaggedSpend: toMoneyString(curRow.untagged_spend),
          categoryTotals: normalizeBuckets(curRow.category_totals),
        }
      : null,
    prevSummary: prevRow
      ? {
          totalIn: toMoneyString(prevRow.total_in),
          totalOut: toMoneyString(prevRow.total_out),
          balance: toMoneyString(prevRow.balance),
          count: Number(prevRow.count ?? 0),
        }
      : null,
    dailyRows: ((dailyRes.data ?? []) as Record<string, unknown>[]).map(
      normalizeDailyRow
    ),
    weeklyRows: ((weeklyRes.data ?? []) as Record<string, unknown>[]).map(
      normalizeWeeklyRow
    ),
    monthlyRows: ((monthlyRes.data ?? []) as Record<string, unknown>[]).map(
      normalizeMonthlyRow
    ),
    periodTransactions,
  };
}
