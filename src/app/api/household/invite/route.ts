import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { getRequestOrigin } from "@/lib/env";
import { fetchUserHouseholdBundle } from "@/lib/household/context";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { uuidSchema } from "@/lib/validation/phase1";
import { householdInviteSchema } from "@/lib/validation/phase6";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "household_invite", 20, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = householdInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid email invitation payload" },
      { status: 400 }
    );
  }

  const invitedEmail = parsed.data.email.trim().toLowerCase();
  if (user.email && invitedEmail === user.email.trim().toLowerCase()) {
    return NextResponse.json(
      { error: "You cannot invite your own email address" },
      { status: 400 }
    );
  }

  const { data: ownerRow } = await supabase
    .from("household_members")
    .select("role")
    .eq("household_id", parsed.data.household_id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!ownerRow || ownerRow.role !== "owner") {
    return NextResponse.json(
      { error: "Only the household owner can invite members" },
      { status: 403 }
    );
  }

  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: invitation, error } = await supabase
    .from("household_invitations")
    .insert({
      household_id: parsed.data.household_id,
      user_id: user.id,
      invited_email: invitedEmail,
      role: "member",
      status: "pending",
      token_hash: tokenHash,
      expires_at: expiresAt,
    })
    .select("id, household_id, invited_email, role, status, expires_at, created_at")
    .single();

  if (error || !invitation) {
    return NextResponse.json({ error: "Unable to create invitation" }, { status: 500 });
  }

  await supabase.from("household_activity_log").insert({
    household_id: parsed.data.household_id,
    actor_user_id: user.id,
    entity_type: "member",
    entity_id: invitation.id,
    action: "invited",
    summary: invitedEmail,
  });

  const inviteLink = `${getRequestOrigin(request)}/household?invite=${invitation.id}`;
  const bundle = await fetchUserHouseholdBundle(supabase, user.id, user.email ?? null);

  return NextResponse.json({ invitation, inviteLink, bundle }, { status: 201 });
}

export async function DELETE(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const id = new URL(request.url).searchParams.get("id");
  if (!id || !uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid invitation id" }, { status: 400 });
  }

  const { data: existing } = await supabase
    .from("household_invitations")
    .select("id, household_id")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
  }

  const { error } = await supabase
    .from("household_invitations")
    .update({ status: "revoked" })
    .eq("id", id);

  if (error) {
    return NextResponse.json(
      { error: "Only the household owner can revoke invitations" },
      { status: 403 }
    );
  }

  const bundle = await fetchUserHouseholdBundle(supabase, user.id, user.email ?? null);
  return NextResponse.json(bundle);
}
