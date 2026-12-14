import type { SupabaseClient } from "@supabase/supabase-js";

export interface HouseholdMemberSummary {
  id: string;
  household_id: string;
  user_id: string;
  role: "owner" | "member";
  display_name: string | null;
  email: string | null;
  joined_at: string;
}

export interface HouseholdInvitationSummary {
  id: string;
  household_id: string;
  household_name: string | null;
  invited_email: string;
  role: "owner" | "member";
  status: "pending" | "accepted" | "declined" | "revoked";
  expires_at: string;
  created_at: string;
}

export interface HouseholdActivityItem {
  id: string;
  household_id: string;
  actor_user_id: string;
  actor_name: string | null;
  entity_type: "transaction" | "budget" | "goal" | "household" | "member";
  entity_id: string | null;
  action:
    | "added"
    | "edited"
    | "deleted"
    | "invited"
    | "joined"
    | "left"
    | "removed"
    | "created"
    | "transferred";
  summary: string | null;
  created_at: string;
}

export interface HouseholdBundle {
  household: {
    id: string;
    name: string;
    currency: string;
    owner_user_id: string;
    my_role: "owner" | "member";
  } | null;
  members: HouseholdMemberSummary[];
  sentInvitations: HouseholdInvitationSummary[];
  receivedInvitations: HouseholdInvitationSummary[];
  activityLog: HouseholdActivityItem[];
}

export async function fetchUserHouseholdBundle(
  supabase: SupabaseClient,
  userId: string,
  userEmail: string | null
): Promise<HouseholdBundle> {
  const { data: memberships } = await supabase
    .from("household_members")
    .select("id, household_id, user_id, role, joined_at")
    .eq("user_id", userId)
    .order("joined_at", { ascending: true });

  const myMembership = memberships?.[0] as
    | { id: string; household_id: string; user_id: string; role: "owner" | "member" }
    | undefined;

  let receivedInvitations: HouseholdInvitationSummary[] = [];
  if (userEmail) {
    const { data: recRows } = await supabase
      .from("household_invitations")
      .select("id, household_id, invited_email, role, status, expires_at, created_at")
      .ilike("invited_email", userEmail.trim().toLowerCase())
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false });

    const hhIds = Array.from(
      new Set((recRows ?? []).map((r: { household_id: string }) => r.household_id))
    );
    const hhNames = new Map<string, string>();
    if (hhIds.length > 0) {
      const { data: hhs } = await supabase
        .from("households")
        .select("id, name")
        .in("id", hhIds);
      for (const hh of hhs ?? []) {
        hhNames.set(String(hh.id), String(hh.name));
      }
    }

    receivedInvitations = (recRows ?? []).map((r) => ({
      id: r.id,
      household_id: r.household_id,
      household_name: hhNames.get(r.household_id) ?? null,
      invited_email: r.invited_email,
      role: r.role as "owner" | "member",
      status: r.status as HouseholdInvitationSummary["status"],
      expires_at: r.expires_at,
      created_at: r.created_at,
    }));
  }

  if (!myMembership) {
    return {
      household: null,
      members: [],
      sentInvitations: [],
      receivedInvitations,
      activityLog: [],
    };
  }

  const hhId = myMembership.household_id;

  const [hhRes, allMembersRes, sentRes, actRes] = await Promise.all([
    supabase
      .from("households")
      .select("id, user_id, name, currency")
      .eq("id", hhId)
      .maybeSingle(),
    supabase
      .from("household_members")
      .select("id, household_id, user_id, role, joined_at")
      .eq("household_id", hhId)
      .order("joined_at", { ascending: true }),
    supabase
      .from("household_invitations")
      .select("id, household_id, invited_email, role, status, expires_at, created_at")
      .eq("household_id", hhId)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }),
    supabase
      .from("household_activity_log")
      .select(
        "id, household_id, actor_user_id, entity_type, entity_id, action, summary, created_at"
      )
      .eq("household_id", hhId)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  const memberUserIds = Array.from(
    new Set((allMembersRes.data ?? []).map((m: { user_id: string }) => m.user_id))
  );
  const profileMap = new Map<
    string,
    { display_name: string | null; email: string | null }
  >();
  if (memberUserIds.length > 0) {
    let profileRows: Array<{
      user_id: string;
      display_name: string | null;
      email: string | null;
    }> = [];
    const { data: rpcProfiles, error: rpcErr } = await supabase.rpc(
      "list_household_member_profiles",
      { p_household_id: hhId }
    );
    if (!rpcErr && Array.isArray(rpcProfiles)) {
      profileRows = rpcProfiles as typeof profileRows;
    } else {
      const { data: fallbackProfiles } = await supabase
        .from("profiles")
        .select("user_id, display_name, email")
        .in("user_id", memberUserIds);
      profileRows = (fallbackProfiles ?? []) as typeof profileRows;
    }
    for (const p of profileRows) {
      profileMap.set(String(p.user_id), {
        display_name: p.display_name ?? null,
        email: p.email ?? null,
      });
    }
  }

  const members: HouseholdMemberSummary[] = (allMembersRes.data ?? []).map((m) => {
    const prof = profileMap.get(m.user_id);
    return {
      id: m.id,
      household_id: m.household_id,
      user_id: m.user_id,
      role: m.role as "owner" | "member",
      display_name: prof?.display_name ?? null,
      email: prof?.email ?? null,
      joined_at: m.joined_at,
    };
  });

  const hhRow = hhRes.data;
  return {
    household: hhRow
      ? {
          id: hhRow.id,
          name: hhRow.name,
          currency: hhRow.currency,
          owner_user_id: hhRow.user_id,
          my_role: myMembership.role,
        }
      : null,
    members,
    sentInvitations: (sentRes.data ?? []).map((r) => ({
      id: r.id,
      household_id: r.household_id,
      household_name: hhRow?.name ?? null,
      invited_email: r.invited_email,
      role: r.role as "owner" | "member",
      status: r.status as HouseholdInvitationSummary["status"],
      expires_at: r.expires_at,
      created_at: r.created_at,
    })),
    receivedInvitations: [],
    activityLog: (actRes.data ?? []).map((a) => {
      const prof = profileMap.get(a.actor_user_id);
      return {
        id: a.id,
        household_id: a.household_id,
        actor_user_id: a.actor_user_id,
        actor_name: prof?.display_name || prof?.email || null,
        entity_type: a.entity_type,
        entity_id: a.entity_id,
        action: a.action,
        summary: a.summary,
        created_at: a.created_at,
      };
    }),
  };
}
