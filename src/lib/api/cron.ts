import { timingSafeEqual } from "node:crypto";

/**
 * Constant-time comparison helper for server-only secret strings.
 */
export function constantTimeSecretsMatch(
  provided: string | null | undefined,
  expected: string | null | undefined
): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Verifies CRON_SECRET on external scheduler requests using constant-time HMAC-safe comparison.
 * Accepts either `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret: <CRON_SECRET>`.
 */
export function isAuthorizedCronRequest(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) return false;

  const authHeader = request.headers.get("authorization");
  const bearerToken =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length)
      : null;
  const headerSecret = request.headers.get("x-cron-secret");

  return (
    constantTimeSecretsMatch(bearerToken, cronSecret) ||
    constantTimeSecretsMatch(headerSecret, cronSecret)
  );
}
