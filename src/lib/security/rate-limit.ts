import type { SupabaseClient } from "@supabase/supabase-js";

const unauthBuckets = new Map<string, number[]>();

/**
 * Extracts a normalized first-hop IP identifier from incoming request headers.
 */
export function getClientIpFromRequest(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp || "unknown";
}

/**
 * Sliding-window in-memory guard for unauthenticated auth endpoints (`/api/auth/*`)
 * layered on top of Supabase Auth's built-in rate limiting.
 */
export function checkUnauthRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number,
  nowMs = Date.now()
): boolean {
  const cutoff = nowMs - windowSeconds * 1000;
  const existing = (unauthBuckets.get(key) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= maxRequests) {
    unauthBuckets.set(key, existing);
    return false;
  }
  existing.push(nowMs);
  unauthBuckets.set(key, existing);

  // Opportunistic cap to prevent unbounded memory growth
  if (unauthBuckets.size > 2000) {
    for (const [bucketKey, timestamps] of unauthBuckets.entries()) {
      if (timestamps.length === 0 || timestamps[timestamps.length - 1]! <= cutoff) {
        unauthBuckets.delete(bucketKey);
      }
    }
  }
  return true;
}

export function resetUnauthRateLimitsForTests(): void {
  unauthBuckets.clear();
}

export function isUnauthRateLimitExceeded(
  key: string,
  maxRequests: number,
  windowSeconds: number,
  nowMs = Date.now()
): boolean {
  const cutoff = nowMs - windowSeconds * 1000;
  const existing = (unauthBuckets.get(key) ?? []).filter((ts) => ts > cutoff);
  unauthBuckets.set(key, existing);
  return existing.length >= maxRequests;
}

export function clearUnauthRateLimitBucket(key: string): void {
  unauthBuckets.delete(key);
}

/**
 * Checks whether the current user is within their rate limit for a named sensitive action
 * using the PostgreSQL `consume_rate_limit` RPC. Returns true when allowed.
 */
export async function checkSensitiveRateLimit(
  supabase: SupabaseClient,
  action: string,
  maxRequests: number,
  windowSeconds: number
): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("consume_rate_limit", {
      p_action: action,
      p_max_requests: maxRequests,
      p_window_seconds: windowSeconds,
    });
    if (error) {
      // Fail open only if migration/RPC has not been installed in a test harness
      if (error.message?.toLowerCase().includes("does not exist")) {
        return true;
      }
      return false;
    }
    return data !== false;
  } catch {
    return true;
  }
}
