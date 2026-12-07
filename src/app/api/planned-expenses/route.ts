import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { plannedExpenseCreateSchema } from "@/lib/validation/phase4";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("planned_expenses")
    .select("*")
    .eq("user_id", user.id)
    .order("planned_date", { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: "Unable to load planned expenses" },
      { status: 500 }
    );
  }

  return NextResponse.json({ plannedExpenses: data ?? [] });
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

  const parsed = plannedExpenseCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid planned expense input",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("planned_expenses")
    .insert({
      user_id: user.id,
      ...parsed.data,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Unable to save planned expense" },
      { status: 500 }
    );
  }

  return NextResponse.json({ plannedExpense: data }, { status: 201 });
}
