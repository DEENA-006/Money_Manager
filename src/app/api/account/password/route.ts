import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { isRecentAuthSatisfied, REAUTH_COOKIE_NAME } from "@/lib/account/reauth";
import { getSupabasePublicEnv } from "@/lib/env";
import { normalizeLocale, translate } from "@/lib/i18n";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { passwordChangeSchema } from "@/lib/validation/phase10";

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

  const allowed = await checkSensitiveRateLimit(supabase, "password_change", 5, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = passwordChangeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "account.passwordTooWeak" },
      { status: 400 }
    );
  }

  const hasCurrentPassword = parsed.data.currentPassword.length > 0;
  const freshMagicLinkVerified = reauth.method === "magiclink";

  if (!hasCurrentPassword && !freshMagicLinkVerified) {
    return NextResponse.json(
      { error: "account.currentPasswordRequired" },
      { status: 400 }
    );
  }

  if (hasCurrentPassword) {
    if (!user.email) {
      return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
    }
    const { url, anonKey } = getSupabasePublicEnv();
    const verifyClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: verifyErr } = await verifyClient.auth.signInWithPassword({
      email: user.email,
      password: parsed.data.currentPassword,
    });
    if (verifyErr) {
      return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
    }
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: parsed.data.newPassword,
  });
  if (updateErr) {
    const msg = updateErr.message?.toLowerCase() ?? "";
    if (msg.includes("same") || msg.includes("different")) {
      return NextResponse.json({ error: "account.passwordSameError" }, { status: 400 });
    }
    return NextResponse.json({ error: "password_update_failed" }, { status: 400 });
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
    title: translate(locale, "account.bell.passwordChangedTitle"),
    body: translate(locale, "account.bell.passwordChangedBody"),
    link: "/account",
  });

  return NextResponse.json({ ok: true });
}
