import { NextResponse } from "next/server";
import {
  findAuthUserByEmail,
  generateSixDigitOtp,
  getActiveEmailProvider,
  hashOtpCode,
  OTP_EXPIRY_MINUTES,
  OTP_RESEND_COOLDOWN_SECONDS,
  sendOtpEmail,
  type OtpPurpose,
} from "@/lib/auth/otp-service";
import {
  checkUnauthRateLimit,
  getClientIpFromRequest,
} from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendOtpBodySchema } from "@/lib/validation/auth";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "auth.errors.sendFailed", message: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const parsed = sendOtpBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "auth.errors.invalidEmail",
        message: "Please enter a valid email address.",
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const emailLower = data.email.trim().toLowerCase();
  const clientIp = getClientIpFromRequest(request);

  if (!checkUnauthRateLimit(`send_otp_ip:${clientIp}`, 20, 900)) {
    return NextResponse.json(
      {
        error: "auth.errors.rateLimited",
        message: "Too many requests. Please wait before trying again.",
      },
      { status: 429 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        error: "auth.errors.supabaseMissing",
        message: "Supabase service credentials are not configured.",
      },
      { status: 503 }
    );
  }

  const emailProvider = getActiveEmailProvider();
  if (!emailProvider) {
    return NextResponse.json(
      {
        error: "auth.errors.emailProviderMissing",
        message:
          "Email delivery is not configured. Set RESEND_API_KEY or SMTP credentials.",
      },
      { status: 503 }
    );
  }

  let verificationType: OtpPurpose = "email";
  let pendingName: string | null = null;
  let signupPassword: string | undefined;

  if (data.mode === "signup") {
    verificationType = "signup";
    pendingName = data.fullName.trim();
    signupPassword = data.password;
  } else if (data.mode === "recovery") {
    verificationType = "recovery";
  } else if (data.mode === "resend") {
    verificationType = data.verificationType;
  } else if (data.mode === "magic") {
    verificationType = "email";
  } else {
    verificationType = data.verificationType ?? (data.password ? "signup" : "email");
    pendingName = (data.fullName ?? data.name)?.trim() || null;
    signupPassword = data.password;
  }

  // Enforce strict per-email 60-second cooldown persisted in Postgres
  const { data: latestRow } = await admin
    .from("email_otp_verifications")
    .select("id, last_sent_at")
    .eq("email", emailLower)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestRow?.last_sent_at) {
    const elapsedMs = Date.now() - new Date(latestRow.last_sent_at).getTime();
    const cooldownMs = OTP_RESEND_COOLDOWN_SECONDS * 1000;
    if (elapsedMs < cooldownMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
      return NextResponse.json(
        {
          error: "auth.errors.rateLimited",
          message: `Please wait ${retryAfterSeconds}s before requesting another code.`,
          retryAfterSeconds,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSeconds) },
        }
      );
    }
  }

  let existingSignupUser: Awaited<ReturnType<typeof findAuthUserByEmail>> = null;
  if (verificationType === "signup") {
    existingSignupUser = await findAuthUserByEmail(admin, emailLower);
    if (existingSignupUser?.email_confirmed_at) {
      return NextResponse.json(
        {
          error: "auth.errors.accountExists",
          message: "An account with this email already exists.",
        },
        { status: 409 }
      );
    }
  } else if (verificationType === "recovery") {
    const existing = await findAuthUserByEmail(admin, emailLower);
    if (!existing) {
      // Uniform response avoids exposing registered emails during password reset.
      return NextResponse.json({
        success: true,
        ok: true,
        recoverySent: true,
        verificationType: "recovery",
        resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        message: "Verification code sent",
      });
    }
  }

  const now = new Date();
  const otp = generateSixDigitOtp();
  const otpHash = hashOtpCode(emailLower, otp);
  const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60_000).toISOString();

  // Invalidate any prior unconsumed codes for this email before storing the new code
  await admin
    .from("email_otp_verifications")
    .update({ consumed_at: now.toISOString() })
    .eq("email", emailLower)
    .is("consumed_at", null);

  const { data: inserted, error: insertErr } = await admin
    .from("email_otp_verifications")
    .insert({
      email: emailLower,
      purpose: verificationType,
      otp_hash: otpHash,
      pending_name: pendingName,
      attempts: 0,
      expires_at: expiresAt,
      last_sent_at: now.toISOString(),
    })
    .select("id")
    .single();

  if (insertErr || !inserted?.id) {
    return NextResponse.json(
      {
        error: "auth.errors.sendFailed",
        message: "Could not store verification request.",
      },
      { status: 500 }
    );
  }

  try {
    await sendOtpEmail({
      to: emailLower,
      purpose: verificationType,
      otp,
    });
  } catch {
    // Roll back the failed send so the user is not locked out for 60 seconds
    await admin.from("email_otp_verifications").delete().eq("id", inserted.id);
    return NextResponse.json(
      {
        error: "auth.errors.sendFailed",
        message: "Couldn't send the verification code. Please try again.",
      },
      { status: 502 }
    );
  }

  // Persist unconfirmed auth user with bcrypt password inside Supabase Auth so verify-otp succeeds
  // cleanly even if password isn't re-submitted on resend or stale browser tab.
  if (verificationType === "signup" && signupPassword) {
    if (existingSignupUser && !existingSignupUser.email_confirmed_at) {
      const existingMeta = (existingSignupUser.user_metadata ?? {}) as Record<
        string,
        unknown
      >;
      await admin.auth.admin.updateUserById(existingSignupUser.id, {
        password: signupPassword,
        ...(pendingName
          ? {
              user_metadata: {
                ...existingMeta,
                full_name: pendingName,
                display_name: pendingName,
              },
            }
          : {}),
      });
    } else if (!existingSignupUser) {
      const createRes = await admin.auth.admin.createUser({
        email: emailLower,
        password: signupPassword,
        email_confirm: false,
        user_metadata: pendingName
          ? { full_name: pendingName, display_name: pendingName }
          : undefined,
      });
      if (createRes?.error) {
        const raced = await findAuthUserByEmail(admin, emailLower);
        if (raced?.email_confirmed_at) {
          await admin.from("email_otp_verifications").delete().eq("id", inserted.id);
          return NextResponse.json(
            {
              error: "auth.errors.accountExists",
              message: "An account with this email already exists.",
            },
            { status: 409 }
          );
        }
        if (raced && !raced.email_confirmed_at) {
          await admin.auth.admin.updateUserById(raced.id, {
            password: signupPassword,
          });
        }
      }
    }
  }

  return NextResponse.json({
    success: true,
    ok: true,
    message: "Verification code sent",
    verificationType,
    resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    ...(verificationType === "recovery" ? { recoverySent: true } : {}),
  });
}
