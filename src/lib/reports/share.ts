import crypto from "node:crypto";

let ephemeralDevShareSecret: string | null = null;
export const REPORT_SHARE_TTL_HOURS = 24;

function getShareSecret(): string {
  const configured =
    process.env.REPORT_SHARE_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Report share signing secret is not configured");
  }
  if (!ephemeralDevShareSecret) {
    ephemeralDevShareSecret = crypto.randomBytes(32).toString("hex");
  }
  return ephemeralDevShareSecret;
}

export function hashShareToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function signPayload(tokenId: string): string {
  return crypto
    .createHmac("sha256", getShareSecret())
    .update(tokenId)
    .digest("base64url");
}

export function createSignedShareToken(): {
  rawToken: string;
  tokenHash: string;
  expiresAtIso: string;
} {
  const tokenId = crypto.randomBytes(18).toString("base64url");
  const sig = signPayload(tokenId);
  const rawToken = `${tokenId}.${sig}`;
  const expiresAtIso = new Date(
    Date.now() + REPORT_SHARE_TTL_HOURS * 60 * 60 * 1000
  ).toISOString();

  return {
    rawToken,
    tokenHash: hashShareToken(rawToken),
    expiresAtIso,
  };
}

export function verifySignedShareToken(rawToken: string): boolean {
  const parts = rawToken.split(".");
  if (parts.length !== 2) return false;
  const [tokenId, providedSig] = parts;
  if (!tokenId || !providedSig) return false;
  try {
    const expectedSig = signPayload(tokenId);
    const a = Buffer.from(providedSig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function isShareLinkExpired(expiresAtIso: string): boolean {
  return Date.parse(expiresAtIso) <= Date.now();
}
