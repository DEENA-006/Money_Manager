import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  categoryDeleteSchema,
  categoryPatchSchema,
  uuidSchema,
} from "@/lib/validation/phase1";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid category id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = categoryPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid category update" }, { status: 400 });
  }

  const updateFields: Record<string, unknown> = { ...parsed.data };
  if (parsed.data.name !== undefined) {
    updateFields.is_custom_name = true;
  }

  const { data, error } = await supabase
    .from("categories")
    .update(updateFields)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json(
      { error: "Unable to update category" },
      { status: error ? 500 : 404 }
    );
  }

  return NextResponse.json({ category: data });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid category id" }, { status: 400 });
  }

  let body: unknown = {};
  try {
    const text = await request.text();
    if (text) body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = categoryDeleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid replacement category" },
      { status: 400 }
    );
  }

  const { error } = await supabase.rpc("delete_category_with_reassign", {
    p_category_id: id,
    p_replacement_category_id: parsed.data.replacement_category_id ?? null,
  });

  if (error) {
    const isNeedsReplacement = error.message.toLowerCase().includes("replacement");
    return NextResponse.json(
      {
        code: isNeedsReplacement ? "REPLACEMENT_REQUIRED" : "DELETE_FAILED",
        error: isNeedsReplacement
          ? "Please choose a replacement category for existing entries"
          : "Unable to delete category",
      },
      { status: isNeedsReplacement ? 409 : 400 }
    );
  }

  return NextResponse.json({ deleted: true });
}
