import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { notifyAccountDeletionLifecycleEmail } from "@/lib/account/deletion";
import { isRecentAuthSatisfied, REAUTH_COOKIE_NAME } from "@/lib/account/reauth";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { normalizeLocale, translate } from "@/lib/i18n";
import { isAppUnlockTokenValid, UNLOCK_COOKIE_NAME } from "@/lib/security/pin";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { accountDeleteRequestSchema } from "@/lib/validation/phase10";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = accountDeleteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "account.deleteConfirmationMismatch" },
      { status: 400 }
    );
  }

  const cookieStore = await cookies();
  const reauth = isRecentAuthSatisfied({
    userId: user.id,
    lastSignInAt: user.last_sign_in_at,
    reauthCookieValue: cookieStore.get(REAUTH_COOKIE_NAME)?.value,
  });
  if (!reauth.ok) {
    return NextResponse.json({ error: "reauth_required" }, { status: 403 });
  }

  const { data: settingsRow } = await supabase
    .from("settings")
    .select("app_lock_enabled, language")
    .eq("user_id", user.id)
    .maybeSingle();

  if (
    settingsRow?.app_lock_enabled &&
    !isAppUnlockTokenValid(cookieStore.get(UNLOCK_COOKIE_NAME)?.value, user.id)
  ) {
    return NextResponse.json({ error: "app_lock_required" }, { status: 423 });
  }

  const allowed = await checkSensitiveRateLimit(
    supabase,
    "account_delete_request",
    5,
    3600
  );
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  // Explicitly pre-check household owner blocker for clean status response
  const { data: membership } = await supabase
    .from("household_members")
    .select("id, household_id, role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (membership?.role === "owner") {
    const { count } = await supabase
      .from("household_members")
      .select("id", { count: "exact", head: true })
      .eq("household_id", membership.household_id)
      .neq("user_id", user.id);

    if ((count ?? 0) > 0) {
      return NextResponse.json(
        { error: "household_owner_transfer_required" },
        { status: 409 }
      );
    }
  }

  const { data: rpcRows, error: rpcErr } = await supabase.rpc(
    "request_account_deletion"
  );
  if (rpcErr) {
    if (rpcErr.message?.includes("household_owner_transfer_required")) {
      return NextResponse.json(
        { error: "household_owner_transfer_required" },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "Unable to schedule account deletion" },
      { status: 500 }
    );
  }

  const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
  const deletionRequestedAt =
    (row?.deletion_requested_at as string | undefined) ?? new Date().toISOString();
  const deletionScheduledFor =
    (row?.deletion_scheduled_for as string | undefined) ??
    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const locale = normalizeLocale(
    (settingsRow?.language as string | null) ?? APP_CONFIG.defaultLanguage
  );

  await supabase.from("notifications").insert({
    user_id: user.id,
    type: "account_security",
    title: translate(locale, "account.bell.deletionRequestedTitle"),
    body: translate(locale, "account.bell.deletionRequestedBody", {
      date: deletionScheduledFor.slice(0, 10),
    }),
    link: "/account",
  });

  await notifyAccountDeletionLifecycleEmail({
    email: user.email,
    locale,
    event: "requested",
    scheduledFor: deletionScheduledFor,
  });

  return NextResponse.json({
    ok: true,
    deletion_requested_at: deletionRequestedAt,
    deletion_scheduled_for: deletionScheduledFor,
  });
}

export async function DELETE() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { error: rpcErr } = await supabase.rpc("cancel_account_deletion");
  if (rpcErr) {
    return NextResponse.json(
      { error: "Unable to cancel account deletion" },
      { status: 500 }
    );
  }

  const { data: settingsRow } = await supabase
    .from("settings")
    .select("language")
    .eq("user_id", user.id)
    .maybeSingle();

  const locale = normalizeLocale(
    (settingsRow?.language as string | null) ?? APP_CONFIG.defaultLanguage
  );

  await supabase.from("notifications").insert({
    user_id: user.id,
    type: "account_security",
    title: translate(locale, "account.bell.deletionCancelledTitle"),
    body: translate(locale, "account.bell.deletionCancelledBody"),
    link: "/account",
  });

  await notifyAccountDeletionLifecycleEmail({
    email: user.email,
    locale,
    event: "cancelled",
  });

  return NextResponse.json({
    ok: true,
    deletion_requested_at: null,
    deletion_scheduled_for: null,
  });
}
