import { NextResponse } from "next/server";
import {
  createReauthToken,
  REAUTH_COOKIE_NAME,
  RECENT_AUTH_WINDOW_SECONDS,
} from "@/lib/account/reauth";
import {
  checkUnauthRateLimit,
  getClientIpFromRequest,
} from "@/lib/security/rate-limit";
import { createSupabaseRouteHandlerClient } from "@/lib/supabase/route-handler";
import {
  mapAuthErrorToKey,
  sanitizeRelativeRedirectPath,
  verifyOtpBodySchema,
} from "@/lib/validation/auth";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "auth.errors.verifyFailed" }, { status: 400 });
  }

  const parsed = verifyOtpBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "auth.errors.invalidCode" },
      { status: 400 }
    );
  }

  const clientIp = getClientIpFromRequest(request);
  const emailLower = parsed.data.email.toLowerCase();
  if (
    !checkUnauthRateLimit(`verify_otp_ip:${clientIp}`, 25, 900) ||
    !checkUnauthRateLimit(`verify_otp_email:${emailLower}`, 10, 900)
  ) {
    return NextResponse.json({ error: "auth.errors.rateLimited" }, { status: 429 });
  }

  const client = await createSupabaseRouteHandlerClient();
  if (!client) {
    return NextResponse.json({ error: "auth.errors.supabaseMissing" }, { status: 503 });
  }

  const { supabase, applyCookies } = client;
  const { data, error } = await supabase.auth.verifyOtp({
    email: parsed.data.email,
    token: parsed.data.code,
    type: parsed.data.verificationType,
  });

  if (error || !data.user) {
    const errorKey = mapAuthErrorToKey(error?.message, "auth.errors.invalidCode");
    const status =
      error?.status === 429 || errorKey === "auth.errors.rateLimited" ? 429 : 401;
    return NextResponse.json({ error: errorKey }, { status });
  }

  const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
  const resolvedName =
    parsed.data.fullName?.trim() ||
    (typeof meta.full_name === "string" ? meta.full_name.trim() : "") ||
    (typeof meta.display_name === "string" ? meta.display_name.trim() : "") ||
    undefined;

  const profilePatch: Record<string, unknown> = {
    email: data.user.email ?? parsed.data.email,
    updated_at: new Date().toISOString(),
  };
  if (resolvedName) {
    profilePatch.display_name = resolvedName.slice(0, 100);
  }

  await supabase.from("profiles").update(profilePatch).eq("user_id", data.user.id);

  const defaultDest =
    parsed.data.verificationType === "recovery" ? "/reset-password" : "/";
  const redirectTo = sanitizeRelativeRedirectPath(parsed.data.redirectTo, defaultDest);

  const res = applyCookies(
    NextResponse.json({
      ok: true,
      redirectTo,
      user: {
        id: data.user.id,
        email: data.user.email ?? parsed.data.email,
        displayName: resolvedName ?? null,
      },
    })
  );

  res.cookies.set(REAUTH_COOKIE_NAME, createReauthToken(data.user.id, "magiclink"), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: RECENT_AUTH_WINDOW_SECONDS,
  });

  return res;
}
