import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { fetchUserHouseholdBundle } from "@/lib/household/context";

export async function POST() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data: myMembership } = await supabase
    .from("household_members")
    .select("id, household_id, role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!myMembership) {
    return NextResponse.json(
      { error: "Not currently in a household" },
      { status: 404 }
    );
  }

  if (myMembership.role === "owner") {
    const { count } = await supabase
      .from("household_members")
      .select("id", { count: "exact", head: true })
      .eq("household_id", myMembership.household_id);

    if ((count ?? 0) > 1) {
      return NextResponse.json(
        { error: "Remove other members before leaving your household" },
        { status: 400 }
      );
    }

    const { error: delHhErr } = await supabase
      .from("households")
      .delete()
      .eq("id", myMembership.household_id)
      .eq("user_id", user.id);

    if (delHhErr) {
      return NextResponse.json(
        { error: "Unable to delete household" },
        { status: 500 }
      );
    }

    await supabase
      .from("settings")
      .update({ active_household_id: null })
      .eq("user_id", user.id);
  } else {
    await supabase.from("household_activity_log").insert({
      household_id: myMembership.household_id,
      actor_user_id: user.id,
      entity_type: "member",
      entity_id: user.id,
      action: "left",
      summary: user.email ?? user.id,
    });

    const { error: leaveErr } = await supabase
      .from("household_members")
      .delete()
      .eq("id", myMembership.id)
      .eq("user_id", user.id);

    if (leaveErr) {
      return NextResponse.json({ error: "Unable to leave household" }, { status: 500 });
    }
  }

  const bundle = await fetchUserHouseholdBundle(supabase, user.id, user.email ?? null);
  return NextResponse.json(bundle);
}
