import { createSignedToken, verifySignedToken } from "@/lib/security/pin";

export const REAUTH_COOKIE_NAME = "mm_reauth_verified";
export const RECENT_AUTH_WINDOW_SECONDS = 600; // 10 minutes

export function createReauthToken(
  userId: string,
  method: "password" | "magiclink" = "password",
  ttlSeconds = RECENT_AUTH_WINDOW_SECONDS
): string {
  const safeTtl = Math.max(60, Math.min(3600, ttlSeconds));
  const expMs = Date.now() + safeTtl * 1000;
  return createSignedToken(`reauth:${userId}:${method}:${expMs}`);
}

export function isReauthTokenValid(
  token: string | undefined | null,
  expectedUserId: string
): { valid: boolean; method: "password" | "magiclink" | null } {
  const payload = verifySignedToken(token);
  if (!payload) return { valid: false, method: null };
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "reauth") {
    return { valid: false, method: null };
  }
  const [, userId, method, expStr] = parts;
  if (userId !== expectedUserId) return { valid: false, method: null };
  const expMs = Number(expStr);
  if (!Number.isFinite(expMs) || Date.now() >= expMs) {
    return { valid: false, method: null };
  }
  return {
    valid: true,
    method: method === "magiclink" ? "magiclink" : "password",
  };
}

export function isRecentAuthSatisfied(params: {
  userId: string;
  lastSignInAt?: string | null;
  reauthCookieValue?: string | null;
  nowMs?: number;
}): {
  ok: boolean;
  via: "session" | "cookie" | null;
  method: "password" | "magiclink" | null;
} {
  const nowMs = params.nowMs ?? Date.now();
  const cookieState = isReauthTokenValid(params.reauthCookieValue, params.userId);
  if (cookieState.valid) {
    return { ok: true, via: "cookie", method: cookieState.method };
  }

  if (params.lastSignInAt) {
    const signInMs = new Date(params.lastSignInAt).getTime();
    if (
      Number.isFinite(signInMs) &&
      nowMs - signInMs <= RECENT_AUTH_WINDOW_SECONDS * 1000
    ) {
      return { ok: true, via: "session", method: null };
    }
  }

  return { ok: false, via: null, method: null };
}
