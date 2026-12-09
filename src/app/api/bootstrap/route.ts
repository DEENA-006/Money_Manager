import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { materializeDueRecurringRulesForUser } from "@/lib/recurring/processor";
import { fetchBootstrapServerSummaries } from "@/lib/analytics/server-summary";
import { fetchPhase4WorkspaceBundle } from "@/lib/decisions/server-data";
import { fetchUserHouseholdBundle } from "@/lib/household/context";
import { APP_CONFIG } from "@/config/app";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data: settings } = await supabase
    .from("settings")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
  await materializeDueRecurringRulesForUser(supabase, user.id, timezone);
  const todayDate = getLocalDateKeyInTimezone(new Date(), timezone);

  const [
    catsRes,
    shortcutsRes,
    txRes,
    dailyRes,
    recurringRes,
    summaries,
    decisions,
    householdBundle,
  ] = await Promise.all([
    supabase
      .from("categories")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("shortcuts")
      .select("*")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    // Recent entries cached locally in Dexie for offline browsing & Smart Bar suggestions;
    // Dashboard/Analytics totals come from uncapped SQL summary views in `summaries`.
    supabase
      .from("transactions")
      .select("*")
      .is("deleted_at", null)
      .order("tx_date", { ascending: false })
      .order("tx_at", { ascending: false })
      .limit(500),
    supabase
      .from("daily_logs")
      .select("*")
      .eq("user_id", user.id)
      .order("log_date", { ascending: false }),
    supabase
      .from("recurring_rules")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    fetchBootstrapServerSummaries(supabase, user.id, todayDate),
    fetchPhase4WorkspaceBundle(supabase, user.id),
    fetchUserHouseholdBundle(supabase, user.id, user.email ?? null),
  ]);

  const safeSettings = settings
    ? (() => {
        const { telegram_chat_id, app_lock_pin_hash, ...rest } = settings as Record<
          string,
          unknown
        >;
        return {
          ...rest,
          telegram_linked: Boolean(telegram_chat_id),
          app_lock_pin_set: Boolean(app_lock_pin_hash),
        };
      })()
    : null;

  return NextResponse.json({
    userId: user.id,
    email: user.email ?? null,
    settings: safeSettings,
    categories: catsRes.data ?? [],
    shortcuts: shortcutsRes.data ?? [],
    transactions: txRes.data ?? [],
    dailyLogs: dailyRes.data ?? [],
    recurringRules: recurringRes.data ?? [],
    summaries,
    budgets: decisions.budgets,
    goals: decisions.goals,
    plannedExpenses: decisions.plannedExpenses,
    loans: decisions.loans,
    billsDues: decisions.billsDues,
    unusualAlerts: decisions.unusualAlerts ?? [],
    household: householdBundle.household,
    householdMembers: householdBundle.members,
  });
}
