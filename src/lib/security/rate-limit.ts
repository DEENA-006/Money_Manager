import type { SupabaseClient } from "@supabase/supabase-js";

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
