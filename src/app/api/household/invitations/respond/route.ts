import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { fetchUserHouseholdBundle } from "@/lib/household/context";
import { householdRespondInviteSchema } from "@/lib/validation/phase6";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = householdRespondInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid invitation decision" }, { status: 400 });
  }

  const { data: hhId, error } = await supabase.rpc("respond_household_invitation", {
    p_invitation_id: parsed.data.invitation_id,
    p_decision: parsed.data.decision,
  });

  if (error) {
    return NextResponse.json(
      { error: "Invitation is invalid or expired" },
      { status: 400 }
    );
  }

  const bundle = await fetchUserHouseholdBundle(supabase, user.id, user.email ?? null);
  return NextResponse.json({ householdId: hhId, ...bundle });
}
