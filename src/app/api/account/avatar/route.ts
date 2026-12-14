import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { AVATAR_MAX_BYTES } from "@/lib/account/avatar";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  validateUploadFileLimits,
} from "@/lib/validation/quick-money";

function hasValidImageMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    );
  }
  if (mimeType === "image/webp") {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "account_avatar", 20, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form payload" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Avatar file is required" }, { status: 400 });
  }

  const limits = validateUploadFileLimits(
    file.name,
    file.size,
    file.type,
    ALLOWED_IMAGE_MIME_TYPES,
    AVATAR_MAX_BYTES
  );
  if (!limits.ok) {
    return NextResponse.json({ error: limits.code }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > AVATAR_MAX_BYTES) {
    return NextResponse.json({ error: "too_large" }, { status: 400 });
  }
  if (!hasValidImageMagicBytes(bytes, file.type)) {
    return NextResponse.json({ error: "invalid_type" }, { status: 400 });
  }

  const ext =
    file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const storagePath = `${user.id}/avatar-${crypto.randomUUID()}.${ext}`;

  const { data: existingProfile } = await supabase
    .from("profiles")
    .select("avatar_path")
    .eq("user_id", user.id)
    .maybeSingle();

  const { error: uploadErr } = await supabase.storage
    .from("avatars")
    .upload(storagePath, bytes, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadErr) {
    return NextResponse.json({ error: "Unable to upload avatar" }, { status: 500 });
  }

  const { error: updateErr } = await supabase.from("profiles").upsert(
    {
      user_id: user.id,
      email: user.email ?? null,
      avatar_path: storagePath,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  if (updateErr) {
    await supabase.storage.from("avatars").remove([storagePath]);
    return NextResponse.json(
      { error: "Unable to save avatar profile" },
      { status: 500 }
    );
  }

  const oldPath = existingProfile?.avatar_path
    ? String(existingProfile.avatar_path)
    : null;
  if (oldPath && oldPath !== storagePath) {
    await supabase.storage.from("avatars").remove([oldPath]);
  }

  const { data: signed } = await supabase.storage
    .from("avatars")
    .createSignedUrl(storagePath, 300);

  return NextResponse.json(
    {
      ok: true,
      avatar_url: signed?.signedUrl ?? null,
    },
    { status: 201 }
  );
}

export async function DELETE() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data: existingProfile } = await supabase
    .from("profiles")
    .select("avatar_path")
    .eq("user_id", user.id)
    .maybeSingle();

  if (existingProfile?.avatar_path) {
    await supabase.storage
      .from("avatars")
      .remove([String(existingProfile.avatar_path)]);
  }

  const { error } = await supabase
    .from("profiles")
    .update({
      avatar_path: null,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: "Unable to remove avatar" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, avatar_url: null });
}
