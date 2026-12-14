import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { QuickAddClient } from "@/components/transactions/quick-add-client";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { isoDateSchema } from "@/lib/validation/phase1";

export const dynamic = "force-dynamic";

export default async function AddPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const params = await searchParams;
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const supabase = await createSupabaseServerClient();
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
        .order("tx_date", { ascending: false })
        .order("tx_at", { ascending: false })
        .limit(60),
    ]);
    initialCategories = (catsRes.data ?? []) as LocalCategory[];
    initialShortcuts = (scRes.data ?? []) as LocalShortcut[];
    initialTransactions = (txRes.data ?? []) as LocalTransaction[];
  }

  const validDate =
    params.date && isoDateSchema.safeParse(params.date).success ? params.date : null;
  const timezone = ctx.settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const initialTodayDate = getLocalDateKeyInTimezone(new Date(), timezone);

  return (
    <QuickAddClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      initialSettings={ctx.settings}
      hasHousehold={ctx.hasHousehold}
      initialDate={validDate}
      initialTodayDate={initialTodayDate}
      initialCategories={initialCategories}
      initialShortcuts={initialShortcuts}
      initialTransactions={initialTransactions}
      deferInitialSync={!ctx.hasHousehold}
    />
  );
}
