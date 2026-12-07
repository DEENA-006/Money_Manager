import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { HistoryClient } from "@/components/transactions/history-client";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";

export const dynamic = "force-dynamic";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; startDate?: string; endDate?: string }>;
}) {
  const [{ q, startDate, endDate }, ctx] = await Promise.all([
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
      initialStartDate={
        typeof startDate === "string" && ISO_DATE_RE.test(startDate) ? startDate : ""
      }
      initialEndDate={
        typeof endDate === "string" && ISO_DATE_RE.test(endDate) ? endDate : ""
      }
    />
  );
}
