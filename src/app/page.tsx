import { redirect } from "next/navigation";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { shiftMonthKey } from "@/lib/dashboard/aggregations";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";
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
    const sixMonthStart = `${shiftMonthKey(todayDate.slice(0, 7), -5)}-01`;

    let initialCategories: LocalCategory[] = [];
    let initialShortcuts: LocalShortcut[] = [];
    let initialTransactions: LocalTransaction[] = [];

    if (supabase) {
      const [catsRes, scRes, txRes] = await Promise.all([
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
          .gte("tx_date", sixMonthStart)
          .order("tx_date", { ascending: false })
          .order("tx_at", { ascending: false })
          .limit(500),
      ]);

      initialCategories = (catsRes.data ?? []) as LocalCategory[];
      initialShortcuts = (scRes.data ?? []) as LocalShortcut[];
      initialTransactions = (txRes.data ?? []) as LocalTransaction[];
    }

    return (
      <DashboardClient
        userId={ctx.userId}
        userEmail={ctx.userEmail}
        displayName={ctx.displayName}
        hasHousehold={ctx.hasHousehold}
        initialSettings={ctx.settings}
        initialTransactions={initialTransactions}
        initialCategories={initialCategories}
        initialShortcuts={initialShortcuts}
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
