import { redirect } from "next/navigation";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchBootstrapServerSummaries } from "@/lib/analytics/server-summary";
import { fetchPhase4WorkspaceBundle } from "@/lib/decisions/server-data";
import type { Phase4WorkspaceBundle } from "@/lib/decisions/types";
import type {
  LocalCategory,
  LocalDailyLog,
  LocalShortcut,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import { WorkspaceHome } from "@/components/home/workspace-home";
import { DashboardClient } from "@/components/dashboard/dashboard-client";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const ctx = await getAuthenticatedAppContext();

  if (ctx.userId) {
    if (ctx.settings && !ctx.settings.onboarding_completed) {
      redirect("/onboarding");
    }

    const supabase = await createSupabaseServerClient();
    const timezone = ctx.settings?.timezone ?? APP_CONFIG.defaultTimezone;
    const todayDate = getLocalDateKeyInTimezone(new Date(), timezone);

    let initialCategories: LocalCategory[] = [];
    let initialShortcuts: LocalShortcut[] = [];
    let initialTransactions: LocalTransaction[] = [];
    let initialDailyLogs: LocalDailyLog[] = [];
    let initialSummaries: LocalSummaryCache | null = null;
    let initialDecisions: Phase4WorkspaceBundle | undefined;

    if (supabase) {
      const [catsRes, scRes, txRes, dlRes, summaries, decisions] = await Promise.all([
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
        // Recent slice for Recent Transactions & initial client render;
        // totals come from uncapped SQL summary views via `initialSummaries`.
        supabase
          .from("transactions")
          .select("*")
          .is("deleted_at", null)
          .order("tx_date", { ascending: false })
          .order("tx_at", { ascending: false })
          .limit(200),
        supabase
          .from("daily_logs")
          .select("*")
          .eq("user_id", ctx.userId)
          .order("log_date", { ascending: false })
          .limit(120),
        fetchBootstrapServerSummaries(supabase, ctx.userId, todayDate),
        fetchPhase4WorkspaceBundle(supabase, ctx.userId),
      ]);

      initialCategories = (catsRes.data ?? []) as LocalCategory[];
      initialShortcuts = (scRes.data ?? []) as LocalShortcut[];
      initialTransactions = (txRes.data ?? []) as LocalTransaction[];
      initialDailyLogs = (dlRes.data ?? []) as LocalDailyLog[];
      initialSummaries = summaries;
      initialDecisions = decisions;
    }

    return (
      <DashboardClient
        userId={ctx.userId}
        userEmail={ctx.userEmail}
        displayName={ctx.displayName}
        hasHousehold={ctx.hasHousehold}
        initialSettings={ctx.settings}
        initialTransactions={initialTransactions}
        initialDailyLogs={initialDailyLogs}
        initialCategories={initialCategories}
        initialShortcuts={initialShortcuts}
        initialSummaries={initialSummaries}
        initialDecisions={initialDecisions}
        deferInitialSync={!ctx.hasHousehold}
      />
    );
  }

  return (
    <WorkspaceHome
      isSupabaseConfigured={ctx.isConfigured}
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      hasHousehold={ctx.hasHousehold}
      settings={ctx.settings}
      settingsLoadError={ctx.settingsLoadError}
    />
  );
}
