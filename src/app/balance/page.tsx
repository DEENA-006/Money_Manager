import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadDecisionWorkspaceProps } from "@/lib/decisions/server-data";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { BalanceClient } from "@/components/decisions/balance-client";

export const dynamic = "force-dynamic";

export default async function BalancePage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });
  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const supabase = await createSupabaseServerClient();
  const data = await loadDecisionWorkspaceProps(supabase, ctx.userId, ctx.settings);

  return (
    <BalanceClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      initialSettings={ctx.settings}
      initialTransactions={data.initialTransactions}
      initialSummaries={data.initialSummaries}
      initialDecisions={data.initialDecisions}
      initialTodayDate={data.todayDate}
    />
  );
}
