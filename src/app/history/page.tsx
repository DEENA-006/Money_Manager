import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";
import { HistoryClient } from "@/components/transactions/history-client";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    startDate?: string;
    endDate?: string;
    memberId?: string;
  }>;
}) {
  const [{ q, startDate, endDate, memberId }, ctx] = await Promise.all([
    searchParams,
    getAuthenticatedAppContext({ requireAuthRedirect: true }),
  ]);

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const parsedQuery = typeof q === "string" ? q.trim() : "";
  const parsedStartDate =
    typeof startDate === "string" && ISO_DATE_RE.test(startDate) ? startDate : "";
  const parsedEndDate =
    typeof endDate === "string" && ISO_DATE_RE.test(endDate) ? endDate : "";
  const parsedMemberId =
    typeof memberId === "string" &&
    (memberId === "all" || memberId === "me" || UUID_RE.test(memberId))
      ? memberId
      : "all";

  const resolvedMemberUuid =
    parsedMemberId === "me"
      ? ctx.userId
      : parsedMemberId !== "all"
        ? parsedMemberId
        : null;

  let initialCategories: LocalCategory[] = [];
  let initialShortcuts: LocalShortcut[] = [];
  let initialTransactions: LocalTransaction[] = [];
  let initialHasMore = false;
  let initialSummary: {
    income: string;
    expense: string;
    net: string;
    count: number;
  } | null = null;
  let initialPreloaded = false;

  const supabase = await createSupabaseServerClient();
  if (supabase) {
    let txQuery = supabase
      .from("transactions")
      .select("*")
      .is("deleted_at", null)
      .order("tx_date", { ascending: false })
      .order("tx_at", { ascending: false })
      .range(0, PAGE_SIZE);

    if (resolvedMemberUuid) txQuery = txQuery.eq("user_id", resolvedMemberUuid);
    if (parsedStartDate) txQuery = txQuery.gte("tx_date", parsedStartDate);
    if (parsedEndDate) txQuery = txQuery.lte("tx_date", parsedEndDate);
    if (parsedQuery) {
      const safeTerm = parsedQuery.replace(/[%_,]/g, "");
      if (safeTerm) {
        txQuery = txQuery.or(`item.ilike.%${safeTerm}%,note.ilike.%${safeTerm}%`);
      }
    }

    const [catsRes, scRes, listRes, summaryRes] = await Promise.all([
      supabase
        .from("categories")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("shortcuts")
        .select("*")
        .eq("user_id", ctx.userId)
        .is("deleted_at", null)
        .order("sort_order", { ascending: true }),
      txQuery,
      resolvedMemberUuid
        ? supabase.rpc("fn_history_summary_member", {
            p_start_date: parsedStartDate || null,
            p_end_date: parsedEndDate || null,
            p_category_id: null,
            p_type: null,
            p_need_want: null,
            p_q: parsedQuery || null,
            p_member_id: resolvedMemberUuid,
          })
        : supabase.rpc("fn_history_summary", {
            p_start_date: parsedStartDate || null,
            p_end_date: parsedEndDate || null,
            p_category_id: null,
            p_type: null,
            p_need_want: null,
            p_q: parsedQuery || null,
          }),
    ]);

    if (!catsRes.error && catsRes.data) {
      initialCategories = catsRes.data as LocalCategory[];
    }
    if (!scRes.error && scRes.data) {
      initialShortcuts = scRes.data as LocalShortcut[];
    }
    if (!listRes.error && listRes.data) {
      const rows = listRes.data as LocalTransaction[];
      initialHasMore = rows.length > PAGE_SIZE;
      initialTransactions = rows.slice(0, PAGE_SIZE);
      initialPreloaded = true;
    }
    if (!summaryRes.error && summaryRes.data) {
      const rawRow = Array.isArray(summaryRes.data)
        ? (summaryRes.data[0] as Record<string, unknown> | undefined)
        : (summaryRes.data as Record<string, unknown> | undefined);
      if (rawRow) {
        initialSummary = {
          income: String(rawRow.total_in ?? "0.00"),
          expense: String(rawRow.total_out ?? "0.00"),
          net: String(rawRow.balance ?? "0.00"),
          count: Number(rawRow.count ?? 0),
        };
      }
    }
  }

  return (
    <HistoryClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      initialSettings={ctx.settings}
      hasHousehold={ctx.hasHousehold}
      initialQuery={typeof q === "string" ? q : ""}
      initialStartDate={parsedStartDate}
      initialEndDate={parsedEndDate}
      initialMemberId={parsedMemberId}
      initialTransactions={initialTransactions}
      initialHasMore={initialHasMore}
      initialSummary={initialSummary}
      initialCategories={initialCategories}
      initialShortcuts={initialShortcuts}
      initialPreloaded={initialPreloaded}
      deferInitialSync={!ctx.hasHousehold}
    />
  );
}
