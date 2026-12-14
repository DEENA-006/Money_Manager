import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { fetchUserHouseholdBundle } from "@/lib/household/context";
import { transferOwnershipSchema } from "@/lib/validation/phase10";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = transferOwnershipSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid transfer request" }, { status: 400 });
  }

  const { error } = await supabase.rpc("transfer_household_ownership", {
    p_household_id: parsed.data.household_id,
    p_new_owner_user_id: parsed.data.new_owner_user_id,
  });

  if (error) {
    const status = error.message?.toLowerCase().includes("owner") ? 403 : 400;
    return NextResponse.json(
      { error: "Unable to transfer household ownership" },
      { status }
    );
  }

  const bundle = await fetchUserHouseholdBundle(supabase, user.id, user.email ?? null);
  return NextResponse.json(bundle);
}
