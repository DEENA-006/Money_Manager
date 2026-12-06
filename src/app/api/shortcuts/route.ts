import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { shortcutCreateSchema } from "@/lib/validation/phase1";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("shortcuts")
    .select("*")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: "Unable to load shortcuts" }, { status: 500 });
  }

  return NextResponse.json({ shortcuts: data ?? [] });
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

  const parsed = shortcutCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid shortcut input",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("shortcuts")
    .insert({
      id: parsed.data.id,
      user_id: user.id,
      household_id: parsed.data.household_id ?? null,
      name: parsed.data.name,
      amount: parsed.data.amount,
      category_id: parsed.data.category_id ?? null,
      type: parsed.data.type,
      need_want:
        parsed.data.type === "expense" ? (parsed.data.need_want ?? null) : null,
      is_private: parsed.data.is_private,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: "Unable to create shortcut" }, { status: 500 });
  }

  return NextResponse.json({ shortcut: data }, { status: 201 });
}
