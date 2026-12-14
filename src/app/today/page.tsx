import type {
  LocalCategory,
  LocalDailyLog,
  LocalShortcut,
  LocalTransaction,
} from "@/lib/offline/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { TodayClient } from "@/components/transactions/today-client";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const supabase = await createSupabaseServerClient();
  let initialCategories: LocalCategory[] = [];
  let initialShortcuts: LocalShortcut[] = [];
  let initialTransactions: LocalTransaction[] = [];
  let initialDailyLogs: LocalDailyLog[] = [];

  if (supabase) {
    const [catsRes, scRes, txRes, dlRes] = await Promise.all([
      supabase
        .from("categories")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("shortcuts")
        .select("*")
        .eq("user_id", ctx.userId)
        .is("deleted_at", null)
        .order("sort_order", { ascending: true }),
      supabase
        .from("transactions")
        .select("*")
        .is("deleted_at", null)
        .order("tx_date", { ascending: false })
        .order("tx_at", { ascending: false })
        .limit(120),
      supabase
        .from("daily_logs")
        .select("*")
        .eq("user_id", ctx.userId)
        .order("log_date", { ascending: false })
        .limit(120),
    ]);
    initialCategories = (catsRes.data ?? []) as LocalCategory[];
    initialShortcuts = (scRes.data ?? []) as LocalShortcut[];
    initialTransactions = (txRes.data ?? []) as LocalTransaction[];
    initialDailyLogs = (dlRes.data ?? []) as LocalDailyLog[];
  }

  return (
    <TodayClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      initialSettings={ctx.settings}
      hasHousehold={ctx.hasHousehold}
      initialCategories={initialCategories}
      initialShortcuts={initialShortcuts}
      initialTransactions={initialTransactions}
      initialDailyLogs={initialDailyLogs}
      deferInitialSync={!ctx.hasHousehold}
    />
  );
}
