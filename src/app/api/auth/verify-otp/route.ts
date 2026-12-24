import { NextResponse } from "next/server";
import {
  createReauthToken,
  REAUTH_COOKIE_NAME,
  RECENT_AUTH_WINDOW_SECONDS,
} from "@/lib/account/reauth";
import {
  findAuthUserByEmail,
  OTP_MAX_ATTEMPTS,
  verifyOtpHash,
  type OtpPurpose,
} from "@/lib/auth/otp-service";
import {
  checkUnauthRateLimit,
  getClientIpFromRequest,
} from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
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
    return NextResponse.json(
      { error: "auth.errors.verifyFailed", message: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const parsed = verifyOtpBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "auth.errors.invalidCode",
        message: "Please enter a valid email address and 6-digit verification code.",
      },
      { status: 400 }
    );
  }

  const submittedOtp = (parsed.data.otp ?? parsed.data.code)!;
  const emailLower = parsed.data.email.trim().toLowerCase();
  const clientIp = getClientIpFromRequest(request);

  if (!checkUnauthRateLimit(`verify_otp_ip:${clientIp}`, 30, 900)) {
    return NextResponse.json(
      {
        error: "auth.errors.rateLimited",
        message: "Too many verification attempts. Please wait a moment.",
      },
      { status: 429 }
    );
  }

  const client = await createSupabaseRouteHandlerClient();
  const admin = createSupabaseAdminClient();
  if (!client || !admin) {
    return NextResponse.json(
      {
        error: "auth.errors.supabaseMissing",
        message: "Supabase authentication is not configured.",
      },
      { status: 503 }
    );
  }

  const { data: otpRecord, error: fetchErr } = await admin
    .from("email_otp_verifications")
    .select("*")
    .eq("email", emailLower)
    .is("consumed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (fetchErr || !otpRecord) {
    return NextResponse.json(
      {
        error: "auth.errors.invalidCode",
        message: "No active verification code found. Request a new code.",
      },
      { status: 400 }
    );
  }

  const now = new Date();
  if (new Date(otpRecord.expires_at).getTime() <= now.getTime()) {
    await admin
      .from("email_otp_verifications")
      .update({ consumed_at: now.toISOString() })
      .eq("id", otpRecord.id);

    return NextResponse.json(
      {
        error: "auth.errors.expiredCode",
        message: "This verification code has expired. Request a new code.",
      },
      { status: 400 }
    );
  }

  if ((otpRecord.attempts ?? 0) >= OTP_MAX_ATTEMPTS) {
    await admin
      .from("email_otp_verifications")
      .update({ consumed_at: now.toISOString() })
      .eq("id", otpRecord.id);

    return NextResponse.json(
      {
        error: "auth.errors.tooManyOtpAttempts",
        message: "Too many incorrect attempts. Please request a new code.",
      },
      { status: 400 }
    );
  }

  const isMatch = verifyOtpHash(emailLower, submittedOtp, otpRecord.otp_hash);
  if (!isMatch) {
    const nextAttempts = (otpRecord.attempts ?? 0) + 1;
    await admin
      .from("email_otp_verifications")
      .update({
        attempts: nextAttempts,
        ...(nextAttempts >= OTP_MAX_ATTEMPTS ? { consumed_at: now.toISOString() } : {}),
      })
      .eq("id", otpRecord.id)
      .eq("attempts", otpRecord.attempts ?? 0);

    const exceeded = nextAttempts >= OTP_MAX_ATTEMPTS;
    return NextResponse.json(
      {
        error: exceeded ? "auth.errors.tooManyOtpAttempts" : "auth.errors.invalidCode",
        message: exceeded
          ? "Too many incorrect attempts. Please request a new code."
          : "That verification code didn't work. Try again.",
        remainingAttempts: Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts),
      },
      { status: 400 }
    );
  }

  const purpose = (otpRecord.purpose as OtpPurpose) || parsed.data.verificationType;
  const resolvedName =
    (parsed.data.fullName ?? parsed.data.name)?.trim() ||
    (typeof otpRecord.pending_name === "string" ? otpRecord.pending_name.trim() : "") ||
    undefined;
  const submittedPassword = parsed.data.password;

  const { supabase, applyCookies } = client;
  let user = await findAuthUserByEmail(admin, emailLower);

  // Validate prerequisites BEFORE consuming the OTP record so recoverable validation checks never burn a valid OTP
  if (!user) {
    if (purpose === "recovery") {
      return NextResponse.json(
        { error: "auth.errors.verifyFailed", message: "Account not found." },
        { status: 400 }
      );
    }
    if (purpose === "signup" && !submittedPassword) {
      return NextResponse.json(
        {
          error: "auth.errors.passwordTooShort",
          message: "Password must be at least 8 characters.",
        },
        { status: 400 }
      );
    }
  } else if (purpose === "signup" && user.email_confirmed_at) {
    return NextResponse.json(
      {
        error: "auth.errors.accountExists",
        message: "An account with this email already exists.",
      },
      { status: 409 }
    );
  }

  // Consume the OTP record atomically before creating/confirming the account
  const { data: consumedRow } = await admin
    .from("email_otp_verifications")
    .update({ consumed_at: now.toISOString() })
    .eq("id", otpRecord.id)
    .is("consumed_at", null)
    .select("id")
    .maybeSingle();

  if (!consumedRow?.id) {
    return NextResponse.json(
      {
        error: "auth.errors.invalidCode",
        message: "This verification code has already been used.",
      },
      { status: 400 }
    );
  }

  if (!user) {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: emailLower,
      ...(submittedPassword ? { password: submittedPassword } : {}),
      email_confirm: true,
      user_metadata: resolvedName
        ? { full_name: resolvedName, display_name: resolvedName }
        : undefined,
    });

    if (createErr || !created.user) {
      const errorKey = mapAuthErrorToKey(
        createErr?.message,
        "auth.errors.verifyFailed"
      );
      return NextResponse.json(
        { error: errorKey, message: "Could not create verified user account." },
        { status: errorKey === "auth.errors.accountExists" ? 409 : 400 }
      );
    }
    user = created.user;
  } else {
    const userMeta = (user.user_metadata ?? {}) as Record<string, unknown>;
    const needsUpdate =
      !user.email_confirmed_at ||
      Boolean(submittedPassword && purpose === "signup") ||
      Boolean(resolvedName);

    if (needsUpdate) {
      const { data: updated, error: updateErr } = await admin.auth.admin.updateUserById(
        user.id,
        {
          email_confirm: true,
          ...(submittedPassword && purpose === "signup"
            ? { password: submittedPassword }
            : {}),
          ...(resolvedName
            ? {
                user_metadata: {
                  ...userMeta,
                  full_name: resolvedName,
                  display_name: resolvedName,
                },
              }
            : {}),
        }
      );
      if (updateErr || !updated.user) {
        return NextResponse.json(
          {
            error: "auth.errors.verifyFailed",
            message: "Could not verify user account.",
          },
          { status: 400 }
        );
      }
      user = updated.user;
    }
  }

  // Issue real Supabase SSR session & JWT cookies cleanly
  if (submittedPassword && purpose !== "recovery") {
    const { error: signInErr } = await supabase.auth.signInWithPassword({
      email: emailLower,
      password: submittedPassword,
    });
    if (signInErr) {
      return NextResponse.json(
        {
          error: mapAuthErrorToKey(signInErr.message, "auth.errors.verifyFailed"),
          message: "Verified user, but could not start session.",
        },
        { status: 400 }
      );
    }
  } else {
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: emailLower,
    });
    const hashedToken = linkData?.properties?.hashed_token;
    if (linkErr || !hashedToken) {
      return NextResponse.json(
        {
          error: "auth.errors.verifyFailed",
          message: "Could not create authenticated session.",
        },
        { status: 500 }
      );
    }

    const { error: exchangeErr } = await supabase.auth.verifyOtp({
      token_hash: hashedToken,
      type: "magiclink",
    });
    if (exchangeErr) {
      return NextResponse.json(
        {
          error: "auth.errors.verifyFailed",
          message: "Could not finalize authenticated session.",
        },
        { status: 500 }
      );
    }
  }

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const finalName =
    resolvedName ||
    (typeof meta.full_name === "string" ? meta.full_name.trim() : "") ||
    (typeof meta.display_name === "string" ? meta.display_name.trim() : "") ||
    undefined;

  const profilePatch: Record<string, unknown> = {
    email: user.email ?? emailLower,
    updated_at: now.toISOString(),
  };
  if (finalName) {
    profilePatch.display_name = finalName.slice(0, 100);
  }
  await admin.from("profiles").update(profilePatch).eq("user_id", user.id);

  const defaultDest = purpose === "recovery" ? "/reset-password" : "/";
  const redirectTo = sanitizeRelativeRedirectPath(parsed.data.redirectTo, defaultDest);

  const res = applyCookies(
    NextResponse.json({
      success: true,
      ok: true,
      redirectTo,
      user: {
        id: user.id,
        email: user.email ?? emailLower,
        displayName: finalName ?? null,
      },
    })
  );

  res.cookies.set(REAUTH_COOKIE_NAME, createReauthToken(user.id, "magiclink"), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: RECENT_AUTH_WINDOW_SECONDS,
  });

  return res;
}
