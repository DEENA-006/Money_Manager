import crypto from "node:crypto";

export const UNLOCK_COOKIE_NAME = "mm_app_unlocked";
export const PIN_RESET_COOKIE_NAME = "mm_pin_reset_verified";
export const WEBAUTHN_CHALLENGE_COOKIE_NAME = "mm_webauthn_challenge";

let ephemeralDevSigningSecret: string | null = null;

function getSigningSecret(): string {
  const configured =
    process.env.APP_LOCK_COOKIE_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("App lock signing secret is not configured");
  }
  if (!ephemeralDevSigningSecret) {
    ephemeralDevSigningSecret = crypto.randomBytes(32).toString("hex");
  }
  return ephemeralDevSigningSecret;
}

/**
 * Hashes a numeric PIN with random 16-byte salt using Node scrypt. Never stores plain text.
 */
export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pin, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

/**
 * Verifies a candidate PIN against a stored `scrypt$<salt>$<hash>` record in constant time.
 */
export function verifyPin(pin: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;

  try {
    const expected = Buffer.from(hexHash, "hex");
    const actual = crypto.scryptSync(pin, salt, expected.length, {
      N: 16384,
      r: 8,
      p: 1,
    });
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function createSignedToken(payload: string): string {
  const hmac = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${hmac}`;
}

export function verifySignedToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const lastDot = token.lastIndexOf(".");
  if (lastDot <= 0) return null;
  const payload = token.slice(0, lastDot);
  const sig = token.slice(lastDot + 1);
  if (!/^[0-9a-f]{64}$/i.test(sig)) return null;

  try {
    const expected = crypto
      .createHmac("sha256", getSigningSecret())
      .update(payload)
      .digest();
    const actual = Buffer.from(sig, "hex");
    if (actual.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(actual, expected)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createAppUnlockToken(userId: string, ttlSeconds = 1800): string {
  const safeTtl = Math.max(60, Math.min(86400, ttlSeconds));
  const expMs = Date.now() + safeTtl * 1000;
  return createSignedToken(`unlock:${userId}:${expMs}`);
}

export function isAppUnlockTokenValid(
  token: string | undefined | null,
  expectedUserId: string
): boolean {
  const payload = verifySignedToken(token);
  if (!payload) return false;
  const parts = payload.split(":");
  if (parts.length !== 3 || parts[0] !== "unlock") return false;
  const [, userId, expStr] = parts;
  if (userId !== expectedUserId) return false;
  const expMs = Number(expStr);
  return Number.isFinite(expMs) && Date.now() < expMs;
}

export function createPinResetToken(userId: string, ttlSeconds = 600): string {
  const expMs = Date.now() + ttlSeconds * 1000;
  return createSignedToken(`pinreset:${userId}:${expMs}`);
}

export function isPinResetTokenValid(
  token: string | undefined | null,
  expectedUserId: string
): boolean {
  const payload = verifySignedToken(token);
  if (!payload) return false;
  const parts = payload.split(":");
  if (parts.length !== 3 || parts[0] !== "pinreset") return false;
  const [, userId, expStr] = parts;
  if (userId !== expectedUserId) return false;
  const expMs = Number(expStr);
  return Number.isFinite(expMs) && Date.now() < expMs;
}
