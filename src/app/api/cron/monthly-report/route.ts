import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/api/cron";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { runMonthlyReportCron } from "@/lib/reports/email-monthly";

async function handleMonthlyReportCron(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Server credentials missing" }, { status: 503 });
  }

  const summary = await runMonthlyReportCron({ admin });
  return NextResponse.json({
    ok: true,
    ...summary,
  });
}

export async function GET(request: Request) {
  return handleMonthlyReportCron(request);
}

export async function POST(request: Request) {
  return handleMonthlyReportCron(request);
}
