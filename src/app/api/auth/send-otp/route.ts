import { NextResponse } from "next/server";
import { getRequestOrigin } from "@/lib/env";
import {
  checkUnauthRateLimit,
  getClientIpFromRequest,
} from "@/lib/security/rate-limit";
import { createSupabaseRouteHandlerClient } from "@/lib/supabase/route-handler";
import {
  mapAuthErrorToKey,
  sanitizeRelativeRedirectPath,
  sendOtpBodySchema,
} from "@/lib/validation/auth";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "auth.errors.sendFailed" }, { status: 400 });
  }

  const parsed = sendOtpBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "auth.errors.invalidEmail" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const emailLower = data.email.toLowerCase();
  const clientIp = getClientIpFromRequest(request);

  if (
    !checkUnauthRateLimit(`send_otp_ip:${clientIp}`, 15, 900) ||
    !checkUnauthRateLimit(`send_otp_email:${emailLower}`, 6, 900)
  ) {
    return NextResponse.json({ error: "auth.errors.rateLimited" }, { status: 429 });
  }

  const client = await createSupabaseRouteHandlerClient();
  if (!client) {
    return NextResponse.json({ error: "auth.errors.supabaseMissing" }, { status: 503 });
  }

  const { supabase, applyCookies } = client;
  const origin = getRequestOrigin(request);

  if (data.mode === "signup") {
    const cleanName = data.fullName.trim();
    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email: data.email,
      password: data.password,
      options: {
        emailRedirectTo: `${origin}/auth/callback`,
        data: {
          full_name: cleanName,
          display_name: cleanName,
        },
      },
    });

    if (signUpError) {
      const errorKey = mapAuthErrorToKey(signUpError.message, "auth.errors.sendFailed");
      const status =
        errorKey === "auth.errors.accountExists"
          ? 409
          : signUpError.status === 429 || errorKey === "auth.errors.rateLimited"
            ? 429
            : 400;
      return NextResponse.json({ error: errorKey }, { status });
    }

    if (
      signUpData.user &&
      Array.isArray(signUpData.user.identities) &&
      signUpData.user.identities.length === 0
    ) {
      return NextResponse.json({ error: "auth.errors.accountExists" }, { status: 409 });
    }

    // If Supabase Confirm Email is ON (`session === null`), signup already emails the confirmation OTP.
    // If Confirm Email is OFF (`session !== null`), clear the unverified session and issue a real email OTP
    // so users always complete real 6-digit email verification cleanly.
    let verificationType: "signup" | "email" = "signup";
    if (signUpData.session) {
      await supabase.auth.signOut();
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: data.email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${origin}/auth/callback`,
        },
      });
      if (otpError) {
        const errorKey = mapAuthErrorToKey(otpError.message, "auth.errors.sendFailed");
        const status =
          otpError.status === 429 || errorKey === "auth.errors.rateLimited" ? 429 : 502;
        return applyCookies(NextResponse.json({ error: errorKey }, { status }));
      }
      verificationType = "email";
    }

    return applyCookies(
      NextResponse.json({
        ok: true,
        verificationType,
        resendCooldownSeconds: 60,
      })
    );
  }

  if (data.mode === "resend") {
    if (data.verificationType === "signup") {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: data.email,
        options: {
          emailRedirectTo: `${origin}/auth/callback`,
        },
      });
      if (error) {
        const errorKey = mapAuthErrorToKey(error.message, "auth.errors.resendFailed");
        return NextResponse.json(
          { error: errorKey },
          {
            status:
              error.status === 429 || errorKey === "auth.errors.rateLimited"
                ? 429
                : 400,
          }
        );
      }
    } else if (data.verificationType === "recovery") {
      const { error } = await supabase.auth.resetPasswordForEmail(data.email, {
        redirectTo: `${origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
      });
      if (
        error &&
        (error.status === 429 || error.message?.toLowerCase().includes("rate"))
      ) {
        return NextResponse.json({ error: "auth.errors.rateLimited" }, { status: 429 });
      }
    } else {
      const nextPath = sanitizeRelativeRedirectPath(data.redirectTo, "/");
      const { error } = await supabase.auth.signInWithOtp({
        email: data.email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        },
      });
      if (error) {
        const errorKey = mapAuthErrorToKey(error.message, "auth.errors.resendFailed");
        return NextResponse.json(
          { error: errorKey },
          {
            status:
              error.status === 429 || errorKey === "auth.errors.rateLimited"
                ? 429
                : 400,
          }
        );
      }
    }

    return applyCookies(
      NextResponse.json({
        ok: true,
        verificationType: data.verificationType,
        resendCooldownSeconds: 60,
      })
    );
  }

  if (data.mode === "recovery") {
    const { error } = await supabase.auth.resetPasswordForEmail(data.email, {
      redirectTo: `${origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
    });
    if (
      error &&
      (error.status === 429 || error.message?.toLowerCase().includes("rate"))
    ) {
      return NextResponse.json({ error: "auth.errors.rateLimited" }, { status: 429 });
    }
    return applyCookies(
      NextResponse.json({
        ok: true,
        recoverySent: true,
        verificationType: "recovery",
        resendCooldownSeconds: 60,
      })
    );
  }

  // Passwordless login OTP fallback ("magic")
  const nextPath = sanitizeRelativeRedirectPath(data.redirectTo, "/");
  const { error: magicErr } = await supabase.auth.signInWithOtp({
    email: data.email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
    },
  });
  if (magicErr) {
    const errorKey = mapAuthErrorToKey(magicErr.message, "auth.errors.sendFailed");
    return NextResponse.json(
      { error: errorKey },
      {
        status:
          magicErr.status === 429 || errorKey === "auth.errors.rateLimited" ? 429 : 400,
      }
    );
  }

  return applyCookies(
    NextResponse.json({
      ok: true,
      verificationType: "email",
      resendCooldownSeconds: 60,
    })
  );
}
