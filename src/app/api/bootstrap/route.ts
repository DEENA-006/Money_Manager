import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { materializeDueRecurringRulesForUser } from "@/lib/recurring/processor";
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

  const [catsRes, shortcutsRes, txRes, dailyRes, recurringRes] = await Promise.all([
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
  ]);

  return NextResponse.json({
    userId: user.id,
    email: user.email ?? null,
    settings,
    categories: catsRes.data ?? [],
    shortcuts: shortcutsRes.data ?? [],
    transactions: txRes.data ?? [],
    dailyLogs: dailyRes.data ?? [],
    recurringRules: recurringRes.data ?? [],
  });
}
