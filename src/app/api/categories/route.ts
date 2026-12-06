import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { categoryCreateSchema } from "@/lib/validation/phase1";

export async function GET(request: Request) {
  const { errorResponse, supabase } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const includeHidden = searchParams.get("includeHidden") !== "false";

  let query = supabase
    .from("categories")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (!includeHidden) {
    query = query.eq("is_hidden", false);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: "Unable to load categories" }, { status: 500 });
  }

  return NextResponse.json({ categories: data ?? [] });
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

  const parsed = categoryCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid category input",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("categories")
    .insert({
      user_id: user.id,
      household_id: parsed.data.household_id ?? null,
      system_key: null,
      name: parsed.data.name,
      is_custom_name: true,
      icon: parsed.data.icon,
      type: parsed.data.type,
      sort_order: 200,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: "Unable to create category" }, { status: 500 });
  }

  return NextResponse.json({ category: data }, { status: 201 });
}
