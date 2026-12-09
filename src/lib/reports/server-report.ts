import type { SupabaseClient } from "@supabase/supabase-js";
import type { LocalTransaction } from "@/lib/offline/db";

export interface ReportSummaryRpcResult {
  date_from: string;
  date_to: string;
  group_by: string;
  totals: {
    total_in: string;
    total_out: string;
    goal_transfers: string;
    balance: string;
    count: number;
    needs_total: string;
    wants_total: string;
    untagged_spend: string;
  };
  series: Array<{
    key: string;
    total_in: string;
    total_out: string;
    goal_transfers: string;
    balance: string;
    count: number;
  }>;
  category_breakdown: Array<{
    category_id: string | null;
    total_in: string;
    total_out: string;
    balance: string;
    count: number;
  }>;
  pivot_rows: Array<{
    category_id: string | null;
    month_key: string;
    total_in: string;
    total_out: string;
    count: number;
  }>;
  top_expenses: Array<{
    id: string;
    user_id: string;
    category_id: string | null;
    amount: string;
    item: string | null;
    need_want: "need" | "want" | null;
    tx_date: string;
    is_private: boolean;
  }>;
}

export async function fetchReportSummaryRpc(params: {
  supabase: SupabaseClient;
  dateFrom: string;
  dateTo: string;
  groupBy: string;
  categoryIds?: string[];
  needWant?: "need" | "want" | "untagged" | "all";
  memberIds?: string[];
  txType?: "income" | "expense" | "goal_transfer" | "all";
}): Promise<ReportSummaryRpcResult | null> {
  const { data, error } = await params.supabase.rpc("report_summary", {
    date_from: params.dateFrom,
    date_to: params.dateTo,
    group_by: params.groupBy,
    category_ids:
      params.categoryIds && params.categoryIds.length > 0 ? params.categoryIds : null,
    need_want: params.needWant && params.needWant !== "all" ? params.needWant : null,
    member_ids:
      params.memberIds && params.memberIds.length > 0 ? params.memberIds : null,
    tx_type: params.txType && params.txType !== "all" ? params.txType : null,
  });

  if (error || !data) {
    return null;
  }

  return data as ReportSummaryRpcResult;
}

export async function fetchFilteredReportTransactions(params: {
  supabase: SupabaseClient;
  dateFrom: string;
  dateTo: string;
  categoryIds?: string[];
  needWant?: "need" | "want" | "untagged" | "all";
  memberIds?: string[];
  txType?: "income" | "expense" | "goal_transfer" | "all";
}): Promise<LocalTransaction[]> {
  let query = params.supabase
    .from("transactions")
    .select("*")
    .is("deleted_at", null)
    .gte("tx_date", params.dateFrom)
    .lte("tx_date", params.dateTo)
    .order("tx_date", { ascending: false })
    .order("tx_at", { ascending: false })
    .limit(500);

  if (params.categoryIds && params.categoryIds.length > 0) {
    query = query.in("category_id", params.categoryIds);
  }
  if (params.needWant === "untagged") {
    query = query.is("need_want", null);
  } else if (params.needWant === "need" || params.needWant === "want") {
    query = query.eq("need_want", params.needWant);
  }
  if (params.memberIds && params.memberIds.length > 0) {
    query = query.in("user_id", params.memberIds);
  }
  if (params.txType && params.txType !== "all") {
    query = query.eq("type", params.txType);
  }

  const { data, error } = await query;
  if (error || !data) {
    return [];
  }
  return data as LocalTransaction[];
}
