import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { normalizeUserPlan } from "@/lib/account/plan";
import { isRecentAuthSatisfied, REAUTH_COOKIE_NAME } from "@/lib/account/reauth";
import { profileUpdateSchema } from "@/lib/validation/phase10";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data: profileRow, error } = await supabase
    .from("profiles")
    .select(
      "user_id, email, display_name, avatar_path, plan, last_active_date, deletion_requested_at, deletion_scheduled_for, created_at"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Unable to load profile" }, { status: 500 });
  }

  let avatarSignedUrl: string | null = null;
  if (profileRow?.avatar_path) {
    const { data: signed } = await supabase.storage
      .from("avatars")
      .createSignedUrl(String(profileRow.avatar_path), 300);
    avatarSignedUrl = signed?.signedUrl ?? null;
  }

  const cookieStore = await cookies();
  const reauthState = isRecentAuthSatisfied({
    userId: user.id,
    lastSignInAt: user.last_sign_in_at,
    reauthCookieValue: cookieStore.get(REAUTH_COOKIE_NAME)?.value,
  });

  const currentEmail = user.email ?? (profileRow?.email as string | null) ?? null;
  const pendingNewEmail =
    typeof (user as { new_email?: string | null }).new_email === "string" &&
    (user as { new_email?: string | null }).new_email !== currentEmail
      ? ((user as { new_email?: string | null }).new_email ?? null)
      : null;

  return NextResponse.json({
    profile: {
      user_id: user.id,
      email: currentEmail,
      pending_new_email: pendingNewEmail,
      display_name: (profileRow?.display_name as string | null) ?? null,
      has_avatar: Boolean(profileRow?.avatar_path),
      avatar_url: avatarSignedUrl,
      plan: normalizeUserPlan(profileRow?.plan as string | null | undefined),
      deletion_requested_at:
        (profileRow?.deletion_requested_at as string | null) ?? null,
      deletion_scheduled_for:
        (profileRow?.deletion_scheduled_for as string | null) ?? null,
      created_at: (profileRow?.created_at as string | null) ?? null,
    },
    reauth: reauthState,
    currentSession: {
      last_sign_in_at: user.last_sign_in_at ?? null,
      email_confirmed_at: user.email_confirmed_at ?? null,
    },
  });
}

export async function PATCH(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "account.invalidDisplayName" },
      { status: 400 }
    );
  }

  const { data: updated, error } = await supabase
    .from("profiles")
    .upsert(
      {
        user_id: user.id,
        email: user.email ?? null,
        display_name: parsed.data.display_name,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    )
    .select("display_name")
    .single();

  if (error) {
    return NextResponse.json({ error: "Unable to save profile" }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    display_name: updated.display_name,
  });
}
