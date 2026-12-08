import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { uuidSchema } from "@/lib/validation/phase1";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_FILES,
  validateUploadFileLimits,
} from "@/lib/validation/phase5";

const SIGNED_URL_TTL_SECONDS = 120;

function resolveSafeMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "";
}

function sanitizeReceiptFilename(name: string): string {
  const base = name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+/, "");
  return (base || "receipt").slice(-80);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid transaction id" }, { status: 400 });
  }

  // Strictly verify owner of the transaction before returning signed URLs
  const { data: tx } = await supabase
    .from("transactions")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (!tx) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
  }

  const { data: rows, error } = await supabase
    .from("transaction_receipts")
    .select(
      "id, transaction_id, file_name, mime_type, file_size, storage_path, created_at"
    )
    .eq("transaction_id", id)
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: "Unable to load receipts" }, { status: 500 });
  }

  const receipts = await Promise.all(
    (rows ?? []).map(async (row) => {
      const { data: signed } = await supabase.storage
        .from("receipts")
        .createSignedUrl(row.storage_path, SIGNED_URL_TTL_SECONDS);

      return {
        id: row.id,
        transaction_id: row.transaction_id,
        file_name: row.file_name,
        mime_type: row.mime_type,
        file_size: row.file_size,
        created_at: row.created_at,
        signedUrl: signed?.signedUrl ?? null,
      };
    })
  );

  return NextResponse.json({ receipts });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid transaction id" }, { status: 400 });
  }

  const { data: tx } = await supabase
    .from("transactions")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (!tx) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid upload payload" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Receipt file is required" }, { status: 400 });
  }

  const mimeType = resolveSafeMimeType(file);
  const check = validateUploadFileLimits(
    file.name,
    file.size,
    mimeType,
    ALLOWED_RECEIPT_MIME_TYPES
  );
  if (!check.ok) {
    return NextResponse.json(
      { error: "Invalid receipt file", code: check.code },
      { status: 400 }
    );
  }

  const { count } = await supabase
    .from("transaction_receipts")
    .select("id", { count: "exact", head: true })
    .eq("transaction_id", id)
    .eq("user_id", user.id);

  if ((count ?? 0) >= MAX_RECEIPT_FILES) {
    return NextResponse.json(
      { error: "Maximum 3 receipts allowed per transaction", code: "max_files" },
      { status: 400 }
    );
  }

  const safeName = sanitizeReceiptFilename(file.name);
  const storagePath = `${user.id}/${id}/${crypto.randomUUID()}-${safeName}`;
  const bytes = new Uint8Array(await file.arrayBuffer());

  const { error: uploadError } = await supabase.storage
    .from("receipts")
    .upload(storagePath, bytes, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json(
      { error: "Unable to upload receipt file" },
      { status: 500 }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from("transaction_receipts")
    .insert({
      transaction_id: id,
      user_id: user.id,
      storage_path: storagePath,
      file_name: safeName,
      mime_type: mimeType,
      file_size: file.size,
    })
    .select(
      "id, transaction_id, file_name, mime_type, file_size, storage_path, created_at"
    )
    .single();

  if (insertError || !inserted) {
    await supabase.storage
      .from("receipts")
      .remove([storagePath])
      .catch(() => {});
    const isMaxTrigger = insertError?.message?.includes("Maximum 3 receipts");
    return NextResponse.json(
      {
        error: isMaxTrigger
          ? "Maximum 3 receipts allowed per transaction"
          : "Unable to save receipt record",
        code: isMaxTrigger ? "max_files" : "save_failed",
      },
      { status: isMaxTrigger ? 400 : 500 }
    );
  }

  const { data: signed } = await supabase.storage
    .from("receipts")
    .createSignedUrl(inserted.storage_path, SIGNED_URL_TTL_SECONDS);

  return NextResponse.json(
    {
      receipt: {
        id: inserted.id,
        transaction_id: inserted.transaction_id,
        file_name: inserted.file_name,
        mime_type: inserted.mime_type,
        file_size: inserted.file_size,
        created_at: inserted.created_at,
        signedUrl: signed?.signedUrl ?? null,
      },
    },
    { status: 201 }
  );
}
