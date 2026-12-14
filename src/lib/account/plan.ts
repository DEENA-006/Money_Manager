export type UserPlan = "free" | "premium";

/**
 * Normalizes a persisted plan flag. Any unknown/null value safely defaults to "free".
 */
export function normalizeUserPlan(raw?: string | null): UserPlan {
  return raw === "premium" ? "premium" : "free";
}

/**
 * Feature flag helper: gates ONLY scheduled monthly PDF report emails.
 * Free users retain access to every other feature in Money Manager.
 */
export function canUseScheduledMonthlyReportEmail(plan?: string | null): boolean {
  return normalizeUserPlan(plan) === "premium";
}
