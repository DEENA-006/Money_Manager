import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  createAppUnlockToken,
  createSignedToken,
  UNLOCK_COOKIE_NAME,
  verifySignedToken,
  WEBAUTHN_CHALLENGE_COOKIE_NAME,
} from "@/lib/security/pin";
import {
  generateWebAuthnChallenge,
  verifyWebAuthnAssertionSignature,
} from "@/lib/security/webauthn";
import { webauthnAuthVerifySchema } from "@/lib/validation/phase6";

export async function GET(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data: creds } = await supabase
    .from("app_lock_credentials")
    .select("credential_id")
    .eq("user_id", user.id);

  if (!creds || creds.length === 0) {
    return NextResponse.json(
      { error: "No biometric passkey registered" },
      { status: 404 }
    );
  }

  const challenge = generateWebAuthnChallenge();
  const rpId = new URL(request.url).hostname;

  const res = NextResponse.json({
    challenge,
    rpId,
    allowCredentials: creds.map((c) => ({
      id: c.credential_id,
      type: "public-key" as const,
    })),
  });

  res.cookies.set(
    WEBAUTHN_CHALLENGE_COOKIE_NAME,
    createSignedToken(`auth:${user.id}:${challenge}:${Date.now() + 300000}`),
    {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: 300,
    }
  );
  return res;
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

  const parsed = webauthnAuthVerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid WebAuthn assertion" }, { status: 400 });
  }

  const cookieStore = await cookies();
  const rawToken = verifySignedToken(
    cookieStore.get(WEBAUTHN_CHALLENGE_COOKIE_NAME)?.value
  );
  if (!rawToken) {
    return NextResponse.json(
      { error: "Authentication challenge expired" },
      { status: 400 }
    );
  }
  const parts = rawToken.split(":");
  if (
    parts.length !== 4 ||
    parts[0] !== "auth" ||
    parts[1] !== user.id ||
    Date.now() > Number(parts[3])
  ) {
    return NextResponse.json(
      { error: "Invalid authentication challenge" },
      { status: 400 }
    );
  }

  const { data: cred } = await supabase
    .from("app_lock_credentials")
    .select("id, public_key, counter")
    .eq("user_id", user.id)
    .eq("credential_id", parsed.data.credentialId)
    .maybeSingle();

  if (!cred) {
    return NextResponse.json({ error: "Unknown passkey credential" }, { status: 401 });
  }

  const valid = verifyWebAuthnAssertionSignature({
    publicKeySpkiBase64: cred.public_key,
    authenticatorDataB64Url: parsed.data.authenticatorData,
    clientDataJSONB64Url: parsed.data.clientDataJSON,
    signatureB64Url: parsed.data.signature,
    expectedChallenge: parts[2]!,
  });

  if (!valid) {
    return NextResponse.json(
      { error: "Biometric verification failed" },
      { status: 401 }
    );
  }

  const { data: settings } = await supabase
    .from("settings")
    .select("app_lock_timeout_seconds")
    .eq("user_id", user.id)
    .maybeSingle();

  await supabase
    .from("app_lock_credentials")
    .update({ counter: Number(cred.counter ?? 0) + 1 })
    .eq("id", cred.id)
    .eq("user_id", user.id);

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
  res.cookies.delete(WEBAUTHN_CHALLENGE_COOKIE_NAME);
  return res;
}
