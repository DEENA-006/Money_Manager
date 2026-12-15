import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { fetchBootstrapServerSummaries } from "@/lib/analytics/server-summary";
import type {
  LocalCategory,
  LocalShortcut,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { AnalyticsClient } from "@/components/analytics/analytics-client";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const supabase = await createSupabaseServerClient();
  const timezone = ctx.settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const todayDate = getLocalDateKeyInTimezone(new Date(), timezone);

  let initialCategories: LocalCategory[] = [];
  let initialShortcuts: LocalShortcut[] = [];
  let initialTransactions: LocalTransaction[] = [];
  let initialSummaries: LocalSummaryCache | null = null;

  if (supabase) {
    const [catsRes, scRes, txRes, summaries] = await Promise.all([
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
        .limit(200),
      fetchBootstrapServerSummaries(supabase, ctx.userId, todayDate),
    ]);

    initialCategories = (catsRes.data ?? []) as LocalCategory[];
    initialShortcuts = (scRes.data ?? []) as LocalShortcut[];
    initialTransactions = (txRes.data ?? []) as LocalTransaction[];
    initialSummaries = summaries;
  }

  return (
    <AnalyticsClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      hasHousehold={ctx.hasHousehold}
      initialSettings={ctx.settings}
      initialTransactions={initialTransactions}
      initialCategories={initialCategories}
      initialShortcuts={initialShortcuts}
      initialSummaries={initialSummaries}
      initialTodayDate={todayDate}
      deferInitialSync={!ctx.hasHousehold}
    />
  );
}
