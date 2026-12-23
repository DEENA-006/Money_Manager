import { NextResponse } from "next/server";
import {
  createReauthToken,
  REAUTH_COOKIE_NAME,
  RECENT_AUTH_WINDOW_SECONDS,
} from "@/lib/account/reauth";
import {
  checkUnauthRateLimit,
  clearUnauthRateLimitBucket,
  getClientIpFromRequest,
  isUnauthRateLimitExceeded,
} from "@/lib/security/rate-limit";
import { createSupabaseRouteHandlerClient } from "@/lib/supabase/route-handler";
import {
  authLoginBodySchema,
  mapAuthErrorToKey,
  sanitizeRelativeRedirectPath,
} from "@/lib/validation/auth";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "auth.errors.authFailed" }, { status: 400 });
  }

  const parsed = authLoginBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "auth.errors.authFailed" },
      { status: 400 }
    );
  }

  const clientIp = getClientIpFromRequest(request);
  const emailLower = parsed.data.email.toLowerCase();
  const failBucketKey = `login_fail:${emailLower}`;

  if (
    isUnauthRateLimitExceeded(failBucketKey, 10, 900) ||
    !checkUnauthRateLimit(`login_ip:${clientIp}`, 100, 900)
  ) {
    return NextResponse.json({ error: "auth.errors.rateLimited" }, { status: 429 });
  }

  const client = await createSupabaseRouteHandlerClient();
  if (!client) {
    return NextResponse.json({ error: "auth.errors.supabaseMissing" }, { status: 503 });
  }

  const { supabase, applyCookies } = client;
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    checkUnauthRateLimit(failBucketKey, 10, 900);
    const errorKey = mapAuthErrorToKey(
      error?.message,
      "auth.errors.invalidCredentials"
    );
    const status =
      error?.status === 429 || errorKey === "auth.errors.rateLimited"
        ? 429
        : errorKey === "auth.errors.emailNotConfirmed"
          ? 403
          : 401;
    return NextResponse.json({ error: errorKey }, { status });
  }

  clearUnauthRateLimitBucket(failBucketKey);

  if (data.user.email) {
    await supabase
      .from("profiles")
      .update({ email: data.user.email, updated_at: new Date().toISOString() })
      .eq("user_id", data.user.id);
  }

  const redirectTo = sanitizeRelativeRedirectPath(parsed.data.redirectTo, "/");
  const res = applyCookies(
    NextResponse.json({
      ok: true,
      redirectTo,
      user: {
        id: data.user.id,
        email: data.user.email ?? parsed.data.email,
      },
    })
  );

  res.cookies.set(REAUTH_COOKIE_NAME, createReauthToken(data.user.id, "password"), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: RECENT_AUTH_WINDOW_SECONDS,
  });

  return res;
}
