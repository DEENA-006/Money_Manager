import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  createReauthToken,
  REAUTH_COOKIE_NAME,
  RECENT_AUTH_WINDOW_SECONDS,
} from "@/lib/account/reauth";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { getRequestOrigin, getSupabasePublicEnv } from "@/lib/env";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { reauthRequestSchema } from "@/lib/validation/phase10";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "account_reauth", 10, 900);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = reauthRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid re-auth request" },
      { status: 400 }
    );
  }

  if (parsed.data.mode === "magiclink") {
    if (!user.email) {
      return NextResponse.json({ error: "Email not available" }, { status: 400 });
    }
    const origin = getRequestOrigin(request);
    const { error } = await supabase.auth.signInWithOtp({
      email: user.email,
      options: {
        emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent("/account?reauth=1")}`,
        shouldCreateUser: false,
      },
    });
    if (error) {
      const isRate =
        error.status === 429 || error.message?.toLowerCase().includes("rate");
      return NextResponse.json(
        { error: isRate ? "rate_limited" : "reauth_send_failed" },
        { status: isRate ? 429 : 502 }
      );
    }
    return NextResponse.json({ ok: true, magicLinkSent: true });
  }

  if (parsed.data.mode === "otp") {
    if (!user.email) {
      return NextResponse.json({ error: "Email not available" }, { status: 400 });
    }
    const { error: otpErr } = await supabase.auth.verifyOtp({
      email: user.email,
      token: parsed.data.code,
      type: "email",
    });
    if (otpErr) {
      const isRate =
        otpErr.status === 429 || otpErr.message?.toLowerCase().includes("rate");
      return NextResponse.json(
        { error: isRate ? "rate_limited" : "auth.errors.invalidCode" },
        { status: isRate ? 429 : 401 }
      );
    }
    const res = NextResponse.json({ ok: true, verified: true, method: "magiclink" });
    res.cookies.set(REAUTH_COOKIE_NAME, createReauthToken(user.id, "magiclink"), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: RECENT_AUTH_WINDOW_SECONDS,
    });
    return res;
  }

  if (!user.email) {
    return NextResponse.json({ error: "Email not available" }, { status: 400 });
  }

  const { url, anonKey } = getSupabasePublicEnv();
  const verifyClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await verifyClient.auth.signInWithPassword({
    email: user.email,
    password: parsed.data.password,
  });

  if (signInErr) {
    return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true, verified: true });
  res.cookies.set(REAUTH_COOKIE_NAME, createReauthToken(user.id, "password"), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: RECENT_AUTH_WINDOW_SECONDS,
  });
  return res;
}
