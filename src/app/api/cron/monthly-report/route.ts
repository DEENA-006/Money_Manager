import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { runMonthlyReportCron } from "@/lib/reports/email-monthly";

async function handleMonthlyReportCron(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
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
