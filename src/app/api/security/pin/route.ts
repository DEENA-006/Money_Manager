import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  createAppUnlockToken,
  hashPin,
  isAppUnlockTokenValid,
  isPinResetTokenValid,
  PIN_RESET_COOKIE_NAME,
  UNLOCK_COOKIE_NAME,
  verifyPin,
} from "@/lib/security/pin";
import { pinConfigUpdateSchema, pinSetupSchema } from "@/lib/validation/phase6";

function isRecentReauth(
  resetToken: string | undefined,
  userId: string,
  lastSignInAt?: string | null
): boolean {
  if (isPinResetTokenValid(resetToken, userId)) return true;
  if (!lastSignInAt) return false;
  const ms = new Date(lastSignInAt).getTime();
  return Number.isFinite(ms) && Date.now() - ms <= 10 * 60 * 1000;
}

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = pinSetupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid PIN", issues: parsed.error.issues.map((i) => i.message) },
      { status: 400 }
    );
  }

  const { data: settings } = await supabase
    .from("settings")
    .select("app_lock_pin_hash, app_lock_enabled, app_lock_timeout_seconds")
    .eq("user_id", user.id)
    .maybeSingle();

  const cookieStore = await cookies();
  const hasExistingPin = Boolean(settings?.app_lock_pin_hash);
  if (hasExistingPin) {
    const validCurrent = parsed.data.currentPin
      ? verifyPin(parsed.data.currentPin, settings?.app_lock_pin_hash)
      : false;
    const validReauth =
      parsed.data.resetViaReauth &&
      isRecentReauth(
        cookieStore.get(PIN_RESET_COOKIE_NAME)?.value,
        user.id,
        user.last_sign_in_at
      );

    if (!validCurrent && !validReauth) {
      return NextResponse.json(
        { error: "Current PIN or recent email re-login required" },
        { status: 403 }
      );
    }
  }

  const nextTimeout =
    parsed.data.timeoutSeconds ?? Number(settings?.app_lock_timeout_seconds ?? 300);

  const { error } = await supabase.from("settings").upsert(
    {
      user_id: user.id,
      app_lock_pin_hash: hashPin(parsed.data.pin),
      app_lock_enabled: true,
      app_lock_timeout_seconds: nextTimeout,
    },
    { onConflict: "user_id" }
  );

  if (error) {
    return NextResponse.json({ error: "Unable to save PIN" }, { status: 500 });
  }

  const unlockTtl = Math.max(nextTimeout || 300, 300);
  const res = NextResponse.json({ ok: true, appLockEnabled: true, pinSet: true });
  res.cookies.set(UNLOCK_COOKIE_NAME, createAppUnlockToken(user.id, unlockTtl), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: unlockTtl,
  });
  res.cookies.delete(PIN_RESET_COOKIE_NAME);
  return res;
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

  const parsed = pinConfigUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid security settings" }, { status: 400 });
  }

  const { data: settings } = await supabase
    .from("settings")
    .select("app_lock_pin_hash, app_lock_enabled, app_lock_timeout_seconds")
    .eq("user_id", user.id)
    .maybeSingle();

  const cookieStore = await cookies();
  const isCurrentlyLocked =
    Boolean(settings?.app_lock_enabled) &&
    !isAppUnlockTokenValid(cookieStore.get(UNLOCK_COOKIE_NAME)?.value, user.id);

  // Turning off app_lock when enabled requires verifying PIN or recent email re-auth
  if (parsed.data.app_lock_enabled === false && settings?.app_lock_enabled) {
    const validPin = parsed.data.currentPin
      ? verifyPin(parsed.data.currentPin, settings?.app_lock_pin_hash)
      : false;
    const validReauth =
      parsed.data.disableResetViaReauth &&
      isRecentReauth(
        cookieStore.get(PIN_RESET_COOKIE_NAME)?.value,
        user.id,
        user.last_sign_in_at
      );
    if (!validPin && !validReauth) {
      return NextResponse.json(
        { error: "Verify your PIN before disabling App Lock" },
        { status: 403 }
      );
    }
  } else if (isCurrentlyLocked) {
    return NextResponse.json({ error: "App is locked" }, { status: 423 });
  }

  if (parsed.data.app_lock_enabled === true && !settings?.app_lock_pin_hash) {
    return NextResponse.json(
      { error: "Set a PIN first before enabling App Lock" },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = { user_id: user.id };
  if (parsed.data.app_lock_enabled !== undefined) {
    updates.app_lock_enabled = parsed.data.app_lock_enabled;
  }
  if (parsed.data.app_lock_timeout_seconds !== undefined) {
    updates.app_lock_timeout_seconds = parsed.data.app_lock_timeout_seconds;
  }
  if (parsed.data.app_lock_biometric_enabled !== undefined) {
    updates.app_lock_biometric_enabled = parsed.data.app_lock_biometric_enabled;
  }

  const { error } = await supabase
    .from("settings")
    .upsert(updates, { onConflict: "user_id" });

  if (error) {
    return NextResponse.json(
      { error: "Unable to update security settings" },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
