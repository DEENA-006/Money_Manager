import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import type {
  LocalCategory,
  LocalDailyLog,
  LocalShortcut,
  LocalTransaction,
} from "@/lib/offline/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { CalendarClient } from "@/components/calendar/calendar-client";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });
  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const supabase = await createSupabaseServerClient();
  const timezone = ctx.settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const todayDate = getLocalDateKeyInTimezone(new Date(), timezone);

  let initialTransactions: LocalTransaction[] = [];
  let initialCategories: LocalCategory[] = [];
  let initialShortcuts: LocalShortcut[] = [];
  let initialDailyLogs: LocalDailyLog[] = [];

  if (supabase) {
    const [txRes, catRes, scRes, dlRes] = await Promise.all([
      supabase
        .from("transactions")
        .select("*")
        .is("deleted_at", null)
        .order("tx_date", { ascending: false })
        .order("tx_at", { ascending: false })
        .limit(500),
      supabase.from("categories").select("*").order("sort_order", { ascending: true }),
      supabase
        .from("shortcuts")
        .select("*")
        .eq("user_id", ctx.userId)
        .is("deleted_at", null)
        .order("sort_order", { ascending: true }),
      supabase
        .from("daily_logs")
        .select("*")
        .eq("user_id", ctx.userId)
        .order("log_date", { ascending: false })
        .limit(120),
    ]);

    initialTransactions = (txRes.data ?? []) as LocalTransaction[];
    initialCategories = (catRes.data ?? []) as LocalCategory[];
    initialShortcuts = (scRes.data ?? []) as LocalShortcut[];
    initialDailyLogs = (dlRes.data ?? []) as LocalDailyLog[];
  }

  return (
    <CalendarClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      hasHousehold={ctx.hasHousehold}
      initialSettings={ctx.settings}
      initialTransactions={initialTransactions}
      initialCategories={initialCategories}
      initialShortcuts={initialShortcuts}
      initialDailyLogs={initialDailyLogs}
      initialTodayDate={todayDate}
    />
  );
}
