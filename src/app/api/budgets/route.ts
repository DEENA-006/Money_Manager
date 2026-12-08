import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { budgetUpsertSchema } from "@/lib/validation/phase4";
import { evaluateUserBudgetAlerts } from "@/lib/decisions/due-reminders";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("budgets")
    .select("*")
    .eq("period", "monthly")
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: "Unable to load budgets" }, { status: 500 });
  }

  return NextResponse.json({ budgets: data ?? [] });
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

  const parsed = budgetUpsertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid budget input",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const {
    category_id,
    amount,
    period,
    alert_80_enabled,
    alert_100_enabled,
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

  // Check if a budget already exists for (user_id, category_id, period, household_id) so update is idempotent
  let existingQuery = supabase
    .from("budgets")
    .select("id")
    .eq("user_id", user.id)
    .eq("period", period);

  existingQuery = resolvedHouseholdId
    ? existingQuery.eq("household_id", resolvedHouseholdId)
    : existingQuery.is("household_id", null);

  existingQuery = category_id
    ? existingQuery.eq("category_id", category_id)
    : existingQuery.is("category_id", null);

  const { data: existing } = await existingQuery.maybeSingle();

  const res = existing
    ? await supabase
        .from("budgets")
        .update({
          amount,
          alert_80_enabled,
          alert_100_enabled,
          is_private: resolvedHouseholdId ? false : is_private,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .eq("user_id", user.id)
        .select("*")
        .single()
    : await supabase
        .from("budgets")
        .insert({
          user_id: user.id,
          household_id: resolvedHouseholdId,
          category_id: category_id ?? null,
          amount,
          period,
          alert_80_enabled,
          alert_100_enabled,
          is_private: resolvedHouseholdId ? false : is_private,
        })
        .select("*")
        .single();

  if (res.error) {
    return NextResponse.json({ error: "Unable to save budget" }, { status: 500 });
  }

  await evaluateUserBudgetAlerts(supabase, user.id, new Date()).catch(() => {});

  return NextResponse.json({ budget: res.data }, { status: existing ? 200 : 201 });
}
