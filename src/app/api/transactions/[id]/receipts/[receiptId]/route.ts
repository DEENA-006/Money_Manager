import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { uuidSchema } from "@/lib/validation/phase1";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; receiptId: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id, receiptId } = await params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(receiptId).success) {
    return NextResponse.json({ error: "Invalid identifier" }, { status: 400 });
  }

  const { data: existing } = await supabase
    .from("transaction_receipts")
    .select("id, storage_path")
    .eq("id", receiptId)
    .eq("transaction_id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
  }

  const { error: deleteError } = await supabase
    .from("transaction_receipts")
    .delete()
    .eq("id", receiptId)
    .eq("transaction_id", id)
    .eq("user_id", user.id);

  if (deleteError) {
    return NextResponse.json({ error: "Unable to delete receipt" }, { status: 500 });
  }

  await supabase.storage
    .from("receipts")
    .remove([existing.storage_path])
    .catch(() => {});

  return NextResponse.json({ ok: true });
}
