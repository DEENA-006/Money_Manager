import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  fetchFilteredReportTransactions,
  fetchReportSummaryRpc,
} from "@/lib/reports/server-report";
import { reportQuerySchema } from "@/lib/validation/phase8";

function parseCsvList(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export async function GET(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const url = new URL(request.url);
  const sp = url.searchParams;

  // Optional calendar month heatmap RPC mode
  const calendarMode = sp.get("calendar") === "1";
  if (calendarMode) {
    const year = Number(sp.get("year"));
    const month = Number(sp.get("month"));
    if (
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100 ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12
    ) {
      return NextResponse.json({ error: "Invalid year or month" }, { status: 400 });
    }
    const memberIds = parseCsvList(sp.get("memberIds"));
    const { data, error } = await supabase.rpc("calendar_month_summary", {
      p_year: year,
      p_month: month,
      member_ids: memberIds.length > 0 ? memberIds : null,
    });

    if (error) {
      return NextResponse.json(
        { error: "Unable to load calendar summary" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      days: data ?? [],
      asOfIso: new Date().toISOString(),
    });
  }

  const parsed = reportQuerySchema.safeParse({
    tab: sp.get("tab") ?? "month",
    dateFrom: sp.get("dateFrom") ?? "",
    dateTo: sp.get("dateTo") ?? "",
    groupBy: sp.get("groupBy") ?? "day",
    categoryIds: parseCsvList(sp.get("categoryIds")),
    needWant: sp.get("needWant") ?? "all",
    memberIds: parseCsvList(sp.get("memberIds")),
    txType: sp.get("txType") ?? "all",
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid report query",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const q = parsed.data;
  if (q.dateFrom > q.dateTo) {
    return NextResponse.json(
      { error: "dateFrom must be on or before dateTo" },
      { status: 400 }
    );
  }

  const [rpcSummary, transactions] = await Promise.all([
    fetchReportSummaryRpc({
      supabase,
      dateFrom: q.dateFrom,
      dateTo: q.dateTo,
      groupBy: q.groupBy,
      categoryIds: q.categoryIds,
      needWant: q.needWant,
      memberIds: q.memberIds,
      txType: q.txType,
    }),
    fetchFilteredReportTransactions({
      supabase,
      dateFrom: q.dateFrom,
      dateTo: q.dateTo,
      categoryIds: q.categoryIds,
      needWant: q.needWant,
      memberIds: q.memberIds,
      txType: q.txType,
    }),
  ]);

  return NextResponse.json({
    rpcSummary,
    transactions,
    viewerUserId: user.id,
    asOfIso: new Date().toISOString(),
  });
}
