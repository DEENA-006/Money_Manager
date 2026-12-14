import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { createSignedShareToken } from "@/lib/reports/share";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { reportShareCreateSchema } from "@/lib/validation/phase8";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("report_share_links")
    .select("id, title, expires_at, revoked_at, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json({ error: "Unable to load share links" }, { status: 500 });
  }

  return NextResponse.json({ shares: data ?? [] });
}

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(
    supabase,
    "report_share_create",
    20,
    3600
  );
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = reportShareCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid share link payload",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const { rawToken, tokenHash, expiresAtIso } = createSignedShareToken();

  const { data, error } = await supabase
    .from("report_share_links")
    .insert({
      user_id: user.id,
      token_hash: tokenHash,
      title: parsed.data.title,
      snapshot: {
        tab: parsed.data.tab,
        dateFrom: parsed.data.dateFrom,
        dateTo: parsed.data.dateTo,
        currency: parsed.data.currency,
        numberFormat: parsed.data.numberFormat,
        locale: parsed.data.locale,
        totals: parsed.data.totals,
        categories: parsed.data.categories,
        asOfIso: parsed.data.asOfIso,
      },
      expires_at: expiresAtIso,
    })
    .select("id, title, expires_at, revoked_at, created_at")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Unable to create share link" }, { status: 500 });
  }

  return NextResponse.json(
    {
      share: data,
      token: rawToken,
      sharePath: `/shared/report/${rawToken}`,
    },
    { status: 201 }
  );
}

export async function DELETE(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing share id" }, { status: 400 });
  }

  const { error } = await supabase
    .from("report_share_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: "Unable to revoke share link" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
