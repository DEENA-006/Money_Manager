import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface AdminAggregateMetrics {
  totalUsers: number;
  newUsers7d: number;
  newUsers30d: number;
  dailyActiveUsers: number;
  notificationsSent: number;
  notificationsFailed: number;
  notificationSuccessRate: number | null;
  pendingDeletions: number;
  generatedAt: string;
}

/**
 * Compares the signed-in, verified user's email against the server-only OWNER_EMAIL env variable.
 * Unverified emails or unset env vars always return false.
 */
export function isOwnerUser(
  user:
    { email?: string | null; email_confirmed_at?: string | null } | null | undefined,
  ownerEmailEnv = process.env.OWNER_EMAIL
): boolean {
  const configured = ownerEmailEnv?.trim().toLowerCase();
  if (!configured || !user?.email) return false;
  // Require verified email so no unconfirmed pending address can claim ownership
  const verifiedAt = user.email_confirmed_at;
  if (!verifiedAt) return false;
  return user.email.trim().toLowerCase() === configured;
}

export function normalizeAdminMetricsRow(
  raw: Record<string, unknown> | null | undefined
): AdminAggregateMetrics {
  const totalUsers = Math.max(0, Number(raw?.total_users ?? 0) || 0);
  const newUsers7d = Math.max(0, Number(raw?.new_users_7d ?? 0) || 0);
  const newUsers30d = Math.max(0, Number(raw?.new_users_30d ?? 0) || 0);
  const dailyActiveUsers = Math.max(0, Number(raw?.daily_active_users ?? 0) || 0);
  const notificationsSent = Math.max(0, Number(raw?.notifications_sent ?? 0) || 0);
  const notificationsFailed = Math.max(0, Number(raw?.notifications_failed ?? 0) || 0);
  const pendingDeletions = Math.max(0, Number(raw?.pending_deletions ?? 0) || 0);

  const totalAttempts = notificationsSent + notificationsFailed;
  const notificationSuccessRate =
    totalAttempts > 0 ? Math.round((notificationsSent / totalAttempts) * 100) : null;

  return {
    totalUsers,
    newUsers7d,
    newUsers30d,
    dailyActiveUsers,
    notificationsSent,
    notificationsFailed,
    notificationSuccessRate,
    pendingDeletions,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Fetches aggregate-only admin counts through `admin_dashboard_counts()` using the service role.
 * Never returns user IDs, names, emails, amounts, transactions, categories, or notes.
 */
export async function fetchOwnerAdminMetrics(): Promise<AdminAggregateMetrics | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const { data, error } = await admin.rpc("admin_dashboard_counts");
  if (error) return null;

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : (data as Record<string, unknown> | null | undefined);

  return normalizeAdminMetricsRow(row);
}
