import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { HistoryClient } from "@/components/transactions/history-client";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";

export const dynamic = "force-dynamic";

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const [{ q }, ctx] = await Promise.all([
    searchParams,
    getAuthenticatedAppContext({ requireAuthRedirect: true }),
  ]);

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  return (
    <HistoryClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      initialSettings={ctx.settings}
      hasHousehold={ctx.hasHousehold}
      initialQuery={typeof q === "string" ? q : ""}
    />
  );
}
