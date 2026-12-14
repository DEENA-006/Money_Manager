import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runAccountDeletionsCron } from "@/lib/account/deletion";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

function secretsMatch(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isAuthorizedCronRequest(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) return false;

  const authHeader = request.headers.get("authorization");
  const bearerToken =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length)
      : null;
  const headerSecret = request.headers.get("x-cron-secret");

  return (
    secretsMatch(bearerToken, cronSecret) || secretsMatch(headerSecret, cronSecret)
  );
}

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
