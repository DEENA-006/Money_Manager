import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hashShareToken, verifySignedShareToken } from "@/lib/reports/share";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!token || !verifySignedShareToken(token)) {
    return NextResponse.json({ error: "Invalid share link" }, { status: 404 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }

  const tokenHash = hashShareToken(token);
  const { data, error } = await admin
    .from("report_share_links")
    .select("id, title, snapshot, expires_at, revoked_at, created_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Share link not found" }, { status: 404 });
  }

  if (data.revoked_at) {
    return NextResponse.json({ error: "Share link has been revoked" }, { status: 410 });
  }

  if (new Date(data.expires_at).getTime() <= Date.now()) {
    return NextResponse.json({ error: "Share link has expired" }, { status: 410 });
  }

  return NextResponse.json(
    {
      title: data.title,
      snapshot: data.snapshot,
      expiresAt: data.expires_at,
      createdAt: data.created_at,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
