"use client";

export interface PushDeviceSummary {
  id: string;
  endpoint_hash?: string | null;
  user_agent: string | null;
  created_at: string;
  last_seen_at: string;
}

export async function getCurrentPushEndpointHash(): Promise<string | null> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !window.crypto?.subtle
  ) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager?.getSubscription() : null;
    if (!sub?.endpoint) return null;
    const digest = await window.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(sub.endpoint)
    );
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeBrowserToPush(
  explicitVapidKey?: string | null
): Promise<{
  ok: boolean;
  reason?: "unsupported" | "denied" | "not_configured" | "no_sw" | "subscribe_failed";
  device?: PushDeviceSummary;
}> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return { ok: false, reason: "unsupported" };
  }

  let vapidPublicKey = explicitVapidKey?.trim() || null;
  if (!vapidPublicKey) {
    try {
      const infoRes = await fetch("/api/push/subscriptions", {
        method: "GET",
        cache: "no-store",
      });
      if (infoRes.ok) {
        const info = (await infoRes.json()) as {
          vapidPublicKey?: string | null;
          pushConfigured?: boolean;
        };
        vapidPublicKey = info.vapidPublicKey ?? null;
      }
    } catch {
      // Fall back cleanly
    }
  }

  if (!vapidPublicKey) {
    return { ok: false, reason: "not_configured" };
  }

  const permission =
    window.Notification.permission === "granted"
      ? "granted"
      : await window.Notification.requestPermission();

  if (permission !== "granted") {
    return { ok: false, reason: "denied" };
  }

  let registration: ServiceWorkerRegistration;
  try {
    registration = await navigator.serviceWorker.ready;
  } catch {
    return { ok: false, reason: "no_sw" };
  }

  try {
    let sub = await registration.pushManager.getSubscription();
    if (!sub) {
      sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    const json = sub.toJSON();
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!json.endpoint || !p256dh || !auth) {
      return { ok: false, reason: "subscribe_failed" };
    }

    const res = await fetch("/api/push/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: json.endpoint,
        keys: { p256dh, auth },
      }),
    });

    if (!res.ok) {
      return { ok: false, reason: "subscribe_failed" };
    }

    const body = (await res.json()) as { device?: PushDeviceSummary };
    return { ok: true, device: body.device };
  } catch {
    return { ok: false, reason: "subscribe_failed" };
  }
}

export function describeUserAgent(ua: string | null): string {
  if (!ua) return "Browser device";
  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome|CriOS/i.test(ua)) browser = "Chrome";
  else if (/Firefox|FxiOS/i.test(ua)) browser = "Firefox";
  else if (/Safari/i.test(ua)) browser = "Safari";

  let os = "Device";
  if (/iPhone|iPad|iPod/i.test(ua)) os = "iPhone / iPad";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "Mac";
  else if (/Linux/i.test(ua)) os = "Linux";

  return `${browser} · ${os}`;
}
