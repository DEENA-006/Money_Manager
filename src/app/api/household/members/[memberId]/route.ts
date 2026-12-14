import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { fetchUserHouseholdBundle } from "@/lib/household/context";
import { uuidSchema } from "@/lib/validation/phase1";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ memberId: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { memberId } = await params;
  if (!uuidSchema.safeParse(memberId).success) {
    return NextResponse.json({ error: "Invalid member id" }, { status: 400 });
  }

  const { data: myMembership } = await supabase
    .from("household_members")
    .select("household_id, role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!myMembership || myMembership.role !== "owner") {
    return NextResponse.json(
      { error: "Only the household owner can remove members" },
      { status: 403 }
    );
  }

  const { data: targetRow } = await supabase
    .from("household_members")
    .select("id, user_id, household_id")
    .eq("household_id", myMembership.household_id)
    .or(`user_id.eq.${memberId},id.eq.${memberId}`)
    .maybeSingle();

  if (!targetRow) {
    return NextResponse.json({ error: "Member not found" }, { status: 404 });
  }

  if (targetRow.user_id === user.id) {
    return NextResponse.json(
      { error: "Owner cannot remove themselves from the household" },
      { status: 400 }
    );
  }

  let targetSummary = targetRow.user_id;
  const { data: memberProfiles } = await supabase.rpc(
    "list_household_member_profiles",
    {
      p_household_id: myMembership.household_id,
    }
  );
  if (Array.isArray(memberProfiles)) {
    const match = memberProfiles.find(
      (p: { user_id?: string }) => p.user_id === targetRow.user_id
    ) as { display_name?: string | null; email?: string | null } | undefined;
    targetSummary = match?.display_name || match?.email || targetRow.user_id;
  }

  const { error: deleteErr } = await supabase
    .from("household_members")
    .delete()
    .eq("id", targetRow.id)
    .eq("household_id", myMembership.household_id);

  if (deleteErr) {
    return NextResponse.json(
      { error: "Unable to remove household member" },
      { status: 500 }
    );
  }

  await supabase.from("household_activity_log").insert({
    household_id: myMembership.household_id,
    actor_user_id: user.id,
    entity_type: "member",
    entity_id: targetRow.user_id,
    action: "removed",
    summary: targetSummary,
  });

  const bundle = await fetchUserHouseholdBundle(supabase, user.id, user.email ?? null);
  return NextResponse.json(bundle);
}
