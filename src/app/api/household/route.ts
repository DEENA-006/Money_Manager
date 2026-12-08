import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { fetchUserHouseholdBundle } from "@/lib/household/context";
import { householdCreateSchema } from "@/lib/validation/phase6";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const bundle = await fetchUserHouseholdBundle(supabase, user.id, user.email ?? null);
  return NextResponse.json(bundle);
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

  const parsed = householdCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid household details" }, { status: 400 });
  }

  // Ensure user isn't already in an active household
  const { data: existingMembership } = await supabase
    .from("household_members")
    .select("household_id")
    .eq("user_id", user.id)
    .limit(1);

  if (existingMembership && existingMembership.length > 0) {
    return NextResponse.json(
      { error: "You already belong to a household" },
      { status: 409 }
    );
  }

  const { data: userSettings } = await supabase
    .from("settings")
    .select("currency")
    .eq("user_id", user.id)
    .maybeSingle();

  const { data: created, error } = await supabase
    .from("households")
    .insert({
      user_id: user.id,
      name: parsed.data.name,
      currency:
        parsed.data.currency ?? userSettings?.currency ?? APP_CONFIG.defaultCurrency,
    })
    .select("id")
    .single();

  if (error || !created) {
    return NextResponse.json({ error: "Unable to create household" }, { status: 500 });
  }

  const bundle = await fetchUserHouseholdBundle(supabase, user.id, user.email ?? null);
  return NextResponse.json(bundle, { status: 201 });
}
