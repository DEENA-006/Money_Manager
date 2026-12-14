import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { isRecentAuthSatisfied, REAUTH_COOKIE_NAME } from "@/lib/account/reauth";
import { getRequestOrigin } from "@/lib/env";
import { normalizeLocale, translate } from "@/lib/i18n";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { emailChangeSchema } from "@/lib/validation/phase10";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const cookieStore = await cookies();
  const reauth = isRecentAuthSatisfied({
    userId: user.id,
    lastSignInAt: user.last_sign_in_at,
    reauthCookieValue: cookieStore.get(REAUTH_COOKIE_NAME)?.value,
  });
  if (!reauth.ok) {
    return NextResponse.json({ error: "reauth_required" }, { status: 403 });
  }

  const allowed = await checkSensitiveRateLimit(supabase, "email_change", 3, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = emailChangeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "auth.errors.invalidEmail" },
      { status: 400 }
    );
  }

  const targetEmail = parsed.data.newEmail.trim().toLowerCase();
  if (user.email && targetEmail === user.email.trim().toLowerCase()) {
    return NextResponse.json({ error: "account.emailSameError" }, { status: 400 });
  }

  const origin = getRequestOrigin(request);
  const { error } = await supabase.auth.updateUser(
    { email: targetEmail },
    {
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent("/account")}`,
    }
  );

  if (error) {
    const msg = error.message?.toLowerCase() ?? "";
    if (msg.includes("rate") || error.status === 429) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
    if (
      msg.includes("already") ||
      msg.includes("registered") ||
      msg.includes("exists")
    ) {
      return NextResponse.json({ error: "account.emailInUseError" }, { status: 409 });
    }
    return NextResponse.json({ error: "email_update_failed" }, { status: 400 });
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
    title: translate(locale, "account.bell.emailChangeTitle"),
    body: translate(locale, "account.bell.emailChangeBody", { email: targetEmail }),
    link: "/account",
  });

  return NextResponse.json({
    ok: true,
    pending_new_email: targetEmail,
  });
}
