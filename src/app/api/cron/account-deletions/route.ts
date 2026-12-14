import { NextResponse } from "next/server";
import { runAccountDeletionsCron } from "@/lib/account/deletion";
import { isAuthorizedCronRequest } from "@/lib/api/cron";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

async function handleAccountDeletionsCron(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Server credentials missing" }, { status: 503 });
  }

  const summary = await runAccountDeletionsCron({ admin });
  return NextResponse.json({
    ok: true,
    ...summary,
  });
}

export async function GET(request: Request) {
  return handleAccountDeletionsCron(request);
}

export async function POST(request: Request) {
  return handleAccountDeletionsCron(request);
}
