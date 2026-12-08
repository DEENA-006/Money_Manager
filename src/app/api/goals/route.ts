import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { goalCreateSchema } from "@/lib/validation/phase4";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("savings_goals")
    .select("*")
    .eq("is_archived", false)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: "Unable to load goals" }, { status: 500 });
  }

  return NextResponse.json({ goals: data ?? [] });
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

  const parsed = goalCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid goal input",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const {
    name,
    goal_type,
    target_amount,
    current_amount,
    target_date,
    leftover_split_pct,
    is_private,
    share_with_household,
  } = parsed.data;

  let resolvedHouseholdId: string | null = null;
  if (share_with_household) {
    const { data: userSettings } = await supabase
      .from("settings")
      .select("active_household_id")
      .eq("user_id", user.id)
      .maybeSingle();
    resolvedHouseholdId = userSettings?.active_household_id ?? null;
  }

  const { data, error } = await supabase
    .from("savings_goals")
    .insert({
      user_id: user.id,
      household_id: resolvedHouseholdId,
      name,
      goal_type,
      target_amount,
      current_amount,
      target_date: target_date ? `${target_date}T00:00:00.000Z` : null,
      leftover_split_pct,
      is_private: resolvedHouseholdId ? false : is_private,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: "Unable to create goal" }, { status: 500 });
  }

  return NextResponse.json({ goal: data }, { status: 201 });
}
