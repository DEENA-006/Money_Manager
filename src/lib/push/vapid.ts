import { sendNotification, setVapidDetails } from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url: string;
  icon?: string;
  badge?: string;
  tag?: string;
}

export function getPublicVapidKey(): string | null {
  const key =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? process.env.VAPID_PUBLIC_KEY ?? "";
  const trimmed = key.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getPrivateVapidKey(): string | null {
  const key = process.env.VAPID_PRIVATE_KEY ?? "";
  const trimmed = key.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getVapidSubject(): string {
  const raw = process.env.VAPID_SUBJECT?.trim();
  return raw && raw.length > 0 ? raw : "mailto:support@example.com";
}

export function isWebPushConfigured(): boolean {
  return Boolean(getPublicVapidKey() && getPrivateVapidKey());
}

export async function sendWebPushToSubscription(
  sub: PushSubscriptionRecord,
  payload: WebPushPayload
): Promise<{ ok: boolean; expired: boolean; statusCode?: number }> {
  const publicKey = getPublicVapidKey();
  const privateKey = getPrivateVapidKey();

  if (!publicKey || !privateKey) {
    return { ok: false, expired: false };
  }

  setVapidDetails(getVapidSubject(), publicKey, privateKey);

  try {
    const result = await sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      },
      JSON.stringify({
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        ...payload,
      }),
      { TTL: 60 * 60 }
    );
    return { ok: true, expired: false, statusCode: result.statusCode };
  } catch (err: unknown) {
    const statusCode =
      typeof err === "object" && err !== null && "statusCode" in err
        ? Number((err as { statusCode?: number }).statusCode)
        : undefined;
    const expired = statusCode === 404 || statusCode === 410;
    return { ok: false, expired, statusCode };
  }
}

export async function dispatchWebPushForUser(
  adminSupabase: SupabaseClient,
  userId: string,
  payload: WebPushPayload
): Promise<{ sent: number; removed: number; failed: number }> {
  if (!isWebPushConfigured()) {
    return { sent: 0, removed: 0, failed: 0 };
  }

  const { data: subs, error } = await adminSupabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userId);

  if (error || !subs || subs.length === 0) {
    return { sent: 0, removed: 0, failed: 0 };
  }

  const outcomes = await Promise.all(
    (subs as PushSubscriptionRecord[]).map(async (sub) => ({
      sub,
      res: await sendWebPushToSubscription(sub, payload),
    }))
  );

  let sent = 0;
  let removed = 0;
  let failed = 0;
  const expiredIds: string[] = [];
  const deliveredIds: string[] = [];

  for (const { sub, res } of outcomes) {
    if (res.ok) {
      sent += 1;
      deliveredIds.push(sub.id);
    } else if (res.expired) {
      removed += 1;
      expiredIds.push(sub.id);
    } else {
      failed += 1;
    }
  }

  if (expiredIds.length > 0) {
    await adminSupabase
      .from("push_subscriptions")
      .delete()
      .in("id", expiredIds)
      .eq("user_id", userId);
  }

  if (deliveredIds.length > 0) {
    await adminSupabase
      .from("push_subscriptions")
      .update({ last_seen_at: new Date().toISOString() })
      .in("id", deliveredIds)
      .eq("user_id", userId);
  }

  if (sent > 0 || failed > 0) {
    const telemetryRows: Array<{
      user_id: string;
      channel: "push";
      status: "sent" | "failed";
    }> = [];
    for (let i = 0; i < sent; i += 1) {
      telemetryRows.push({ user_id: userId, channel: "push", status: "sent" });
    }
    for (let i = 0; i < failed; i += 1) {
      telemetryRows.push({ user_id: userId, channel: "push", status: "failed" });
    }
    try {
      await adminSupabase.from("notification_delivery_logs").insert(telemetryRows);
    } catch {
      // Telemetry insert must never block push delivery
    }
  }

  return { sent, removed, failed };
}
