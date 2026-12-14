import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import {
  ReportsClient,
  type ReportShareLinkRow,
  type SavedReportViewRow,
} from "@/components/reports/reports-client";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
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
  let initialBudgets: BudgetRecord[] = [];
  let initialGoals: SavingsGoalRecord[] = [];
  let initialSavedViews: SavedReportViewRow[] = [];
  let initialShareLinks: ReportShareLinkRow[] = [];

  if (supabase) {
    const [txRes, catRes, scRes, bRes, gRes, viewsRes, sharesRes] = await Promise.all([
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
      supabase.from("budgets").select("*").eq("period", "monthly"),
      supabase.from("savings_goals").select("*").is("archived_at", null),
      supabase
        .from("saved_report_views")
        .select("*")
        .eq("user_id", ctx.userId)
        .order("updated_at", { ascending: false })
        .limit(50),
      supabase
        .from("report_share_links")
        .select("id, title, expires_at, revoked_at, created_at")
        .eq("user_id", ctx.userId)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    initialTransactions = (txRes.data ?? []) as LocalTransaction[];
    initialCategories = (catRes.data ?? []) as LocalCategory[];
    initialShortcuts = (scRes.data ?? []) as LocalShortcut[];
    initialBudgets = (bRes.data ?? []) as BudgetRecord[];
    initialGoals = (gRes.data ?? []) as SavingsGoalRecord[];
    initialSavedViews = (viewsRes.data ?? []) as SavedReportViewRow[];
    initialShareLinks = (sharesRes.data ?? []) as ReportShareLinkRow[];
  }

  return (
    <ReportsClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      hasHousehold={ctx.hasHousehold}
      initialSettings={ctx.settings}
      initialTransactions={initialTransactions}
      initialCategories={initialCategories}
      initialShortcuts={initialShortcuts}
      initialBudgets={initialBudgets}
      initialGoals={initialGoals}
      initialSavedViews={initialSavedViews}
      initialShareLinks={initialShareLinks}
      initialTodayDate={todayDate}
      deferInitialSync={!ctx.hasHousehold}
    />
  );
}
