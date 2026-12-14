import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { uuidSchema } from "@/lib/validation/phase1";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ batchId: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "import_undo", 20, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const { batchId } = await params;
  if (!uuidSchema.safeParse(batchId).success) {
    return NextResponse.json({ error: "Invalid batch id" }, { status: 400 });
  }

  const { data: batch, error: batchError } = await supabase
    .from("import_batches")
    .select("*")
    .eq("id", batchId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (batchError || !batch) {
    return NextResponse.json({ error: "Import batch not found" }, { status: 404 });
  }

  if (batch.undone_at) {
    return NextResponse.json(
      { error: "This import has already been undone" },
      { status: 409 }
    );
  }

  if (new Date(batch.expires_at).getTime() < Date.now()) {
    return NextResponse.json(
      { error: "Undo window (24 hours) has expired" },
      { status: 410 }
    );
  }

  const nowIso = new Date().toISOString();

  const { data: deletedRows, error: txError } = await supabase
    .from("transactions")
    .update({ deleted_at: nowIso, updated_at: nowIso })
    .eq("user_id", user.id)
    .eq("import_batch_id", batchId)
    .is("deleted_at", null)
    .select("id");

  if (txError) {
    return NextResponse.json(
      { error: "Unable to undo imported transactions" },
      { status: 500 }
    );
  }

  const { error: updateBatchErr } = await supabase
    .from("import_batches")
    .update({ undone_at: nowIso })
    .eq("id", batchId)
    .eq("user_id", user.id);

  if (updateBatchErr) {
    return NextResponse.json(
      { error: "Unable to finalize import undo" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    undoneCount: deletedRows?.length ?? 0,
  });
}
