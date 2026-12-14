import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  createAppUnlockToken,
  UNLOCK_COOKIE_NAME,
  verifyPin,
} from "@/lib/security/pin";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { pinVerifySchema } from "@/lib/validation/phase6";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "pin_verify", 10, 900);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = pinVerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid PIN format" }, { status: 400 });
  }

  const { data: settings } = await supabase
    .from("settings")
    .select("app_lock_pin_hash, app_lock_timeout_seconds")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!verifyPin(parsed.data.pin, settings?.app_lock_pin_hash)) {
    return NextResponse.json({ error: "Incorrect PIN" }, { status: 401 });
  }

  const timeoutSec = Number(settings?.app_lock_timeout_seconds ?? 300);
  const unlockTtl = Math.max(timeoutSec || 300, 300);

  const res = NextResponse.json({ unlocked: true });
  res.cookies.set(UNLOCK_COOKIE_NAME, createAppUnlockToken(user.id, unlockTtl), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: unlockTtl,
  });
  return res;
}
