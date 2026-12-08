import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { normalizeMerchantKey } from "@/lib/import/upi-parser";
import { merchantMappingUpsertSchema } from "@/lib/validation/phase5";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const nowIso = new Date().toISOString();

  const [mappingsRes, batchesRes] = await Promise.all([
    supabase
      .from("merchant_category_mappings")
      .select("id, normalized_merchant, category_id, type, updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false }),
    supabase
      .from("import_batches")
      .select(
        "id, source, file_name, added_count, skipped_count, needs_review_count, created_at, expires_at, undone_at"
      )
      .eq("user_id", user.id)
      .is("undone_at", null)
      .gte("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  if (mappingsRes.error || batchesRes.error) {
    return NextResponse.json(
      { error: "Unable to load import settings" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    mappings: mappingsRes.data ?? [],
    activeBatches: batchesRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = merchantMappingUpsertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid mapping payload",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const normalized = normalizeMerchantKey(parsed.data.normalized_merchant);
  if (!normalized) {
    return NextResponse.json({ error: "Invalid merchant name" }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from("merchant_category_mappings")
    .upsert(
      {
        user_id: user.id,
        normalized_merchant: normalized,
        category_id: parsed.data.category_id,
        type: parsed.data.type,
        updated_at: nowIso,
      },
      { onConflict: "user_id,normalized_merchant,type" }
    )
    .select("id, normalized_merchant, category_id, type, updated_at")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Unable to save merchant mapping" },
      { status: 500 }
    );
  }

  return NextResponse.json({ mapping: data }, { status: 201 });
}
