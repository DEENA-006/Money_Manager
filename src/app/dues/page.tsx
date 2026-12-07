import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadDecisionWorkspaceProps } from "@/lib/decisions/server-data";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { DuesClient } from "@/components/decisions/dues-client";

export const dynamic = "force-dynamic";

export default async function DuesPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });
  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const supabase = await createSupabaseServerClient();
  const data = await loadDecisionWorkspaceProps(supabase, ctx.userId, ctx.settings);

  return (
    <DuesClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      initialSettings={ctx.settings}
      initialCategories={data.initialCategories}
      initialSummaries={data.initialSummaries}
      initialDecisions={data.initialDecisions}
      initialTodayDate={data.todayDate}
    />
  );
}
