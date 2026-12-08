import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  createSignedToken,
  verifySignedToken,
  WEBAUTHN_CHALLENGE_COOKIE_NAME,
} from "@/lib/security/pin";
import {
  generateWebAuthnChallenge,
  parseWebAuthnClientData,
} from "@/lib/security/webauthn";
import { uuidSchema } from "@/lib/validation/phase1";
import { webauthnRegisterVerifySchema } from "@/lib/validation/phase6";

export async function GET(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data: existingCreds } = await supabase
    .from("app_lock_credentials")
    .select("credential_id")
    .eq("user_id", user.id);

  const challenge = generateWebAuthnChallenge();
  const host = new URL(request.url).hostname;

  const res = NextResponse.json({
    challenge,
    rp: {
      name: APP_CONFIG.name,
      id: host,
    },
    user: {
      id: user.id,
      name: user.email ?? user.id,
      displayName: user.email ?? APP_CONFIG.name,
    },
    excludeCredentials: (existingCreds ?? []).map((c) => ({
      id: c.credential_id,
      type: "public-key" as const,
    })),
  });

  res.cookies.set(
    WEBAUTHN_CHALLENGE_COOKIE_NAME,
    createSignedToken(`reg:${user.id}:${challenge}:${Date.now() + 300000}`),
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

  const parsed = webauthnRegisterVerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid passkey payload" }, { status: 400 });
  }

  const cookieStore = await cookies();
  const rawToken = verifySignedToken(
    cookieStore.get(WEBAUTHN_CHALLENGE_COOKIE_NAME)?.value
  );
  if (!rawToken) {
    return NextResponse.json(
      { error: "Registration challenge expired" },
      { status: 400 }
    );
  }
  const parts = rawToken.split(":");
  if (
    parts.length !== 4 ||
    parts[0] !== "reg" ||
    parts[1] !== user.id ||
    Date.now() > Number(parts[3])
  ) {
    return NextResponse.json(
      { error: "Invalid registration challenge" },
      { status: 400 }
    );
  }

  const expectedChallenge = parts[2]!;
  const clientData = parseWebAuthnClientData(parsed.data.clientDataJSON);
  if (
    !clientData ||
    clientData.type !== "webauthn.create" ||
    clientData.challenge !== expectedChallenge
  ) {
    return NextResponse.json({ error: "WebAuthn challenge mismatch" }, { status: 400 });
  }

  const { data: cred, error } = await supabase
    .from("app_lock_credentials")
    .upsert(
      {
        user_id: user.id,
        credential_id: parsed.data.credentialId,
        public_key: parsed.data.publicKeySpkiBase64,
        counter: 0,
        device_label: parsed.data.deviceLabel,
      },
      { onConflict: "user_id,credential_id" }
    )
    .select("id, device_label, created_at")
    .single();

  if (error || !cred) {
    return NextResponse.json(
      { error: "Unable to save biometric passkey" },
      { status: 500 }
    );
  }

  await supabase
    .from("settings")
    .upsert(
      { user_id: user.id, app_lock_biometric_enabled: true },
      { onConflict: "user_id" }
    );

  const res = NextResponse.json({ credential: cred }, { status: 201 });
  res.cookies.delete(WEBAUTHN_CHALLENGE_COOKIE_NAME);
  return res;
}

export async function DELETE(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const id = new URL(request.url).searchParams.get("id");
  if (!id || !uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid credential id" }, { status: 400 });
  }

  const { error } = await supabase
    .from("app_lock_credentials")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: "Unable to remove passkey" }, { status: 500 });
  }

  const { count } = await supabase
    .from("app_lock_credentials")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  if ((count ?? 0) === 0) {
    await supabase
      .from("settings")
      .update({ app_lock_biometric_enabled: false })
      .eq("user_id", user.id);
  }

  return NextResponse.json({ ok: true });
}
