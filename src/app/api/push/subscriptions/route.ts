import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { pushSubscriptionSchema } from "@/lib/validation/phase2";
import { getPublicVapidKey, isWebPushConfigured } from "@/lib/push/vapid";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

function hashEndpoint(endpoint: string | null | undefined): string | null {
  if (!endpoint) return null;
  return crypto.createHash("sha256").update(endpoint).digest("hex");
}

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, user_agent, created_at, last_seen_at")
    .eq("user_id", user.id)
    .order("last_seen_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Unable to load push devices" }, { status: 500 });
  }

  const devices = (data ?? []).map((row) => ({
    id: row.id as string,
    endpoint_hash: hashEndpoint(row.endpoint as string | null | undefined),
    user_agent: (row.user_agent as string | null) ?? null,
    created_at: row.created_at as string,
    last_seen_at: (row.last_seen_at as string | null) ?? (row.created_at as string),
  }));

  return NextResponse.json({
    devices,
    pushConfigured: isWebPushConfigured(),
    vapidPublicKey: getPublicVapidKey(),
  });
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

  const parsed = pushSubscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid push subscription",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();
  const userAgent = request.headers.get("user-agent")?.slice(0, 500) ?? null;
  const { endpoint, keys } = parsed.data;

  const { data: existing } = await supabase
    .from("push_subscriptions")
    .select("id")
    .eq("user_id", user.id)
    .eq("endpoint", endpoint)
    .maybeSingle();

  if (existing?.id) {
    const { data: updated, error: updateError } = await supabase
      .from("push_subscriptions")
      .update({
        p256dh: keys.p256dh,
        auth: keys.auth,
        user_agent: userAgent,
        last_seen_at: nowIso,
      })
      .eq("id", existing.id)
      .eq("user_id", user.id)
      .select("id, user_agent, created_at, last_seen_at")
      .single();

    if (updateError) {
      return NextResponse.json(
        { error: "Unable to update push device" },
        { status: 500 }
      );
    }

    return NextResponse.json({ device: updated }, { status: 200 });
  }

  const { data: inserted, error: insertError } = await supabase
    .from("push_subscriptions")
    .insert({
      user_id: user.id,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      user_agent: userAgent,
      last_seen_at: nowIso,
    })
    .select("id, user_agent, created_at, last_seen_at")
    .single();

  if (!insertError && inserted) {
    return NextResponse.json({ device: inserted }, { status: 201 });
  }

  // Handle shared browser profile endpoint already bound to an earlier session
  if (insertError?.code === "23505") {
    const admin = createSupabaseAdminClient();
    if (admin) {
      const { data: reassigned, error: reassignError } = await admin
        .from("push_subscriptions")
        .update({
          user_id: user.id,
          p256dh: keys.p256dh,
          auth: keys.auth,
          user_agent: userAgent,
          last_seen_at: nowIso,
        })
        .eq("endpoint", endpoint)
        .select("id, user_agent, created_at, last_seen_at")
        .single();

      if (!reassignError && reassigned) {
        return NextResponse.json({ device: reassigned }, { status: 200 });
      }
    }
  }

  return NextResponse.json({ error: "Unable to save push device" }, { status: 500 });
}
