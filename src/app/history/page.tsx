import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { HistoryClient } from "@/components/transactions/history-client";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";

export const dynamic = "force-dynamic";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    startDate?: string;
    endDate?: string;
    memberId?: string;
  }>;
}) {
  const [{ q, startDate, endDate, memberId }, ctx] = await Promise.all([
    searchParams,
    getAuthenticatedAppContext({ requireAuthRedirect: true }),
  ]);

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const parsedMemberId =
    typeof memberId === "string" &&
    (memberId === "all" || memberId === "me" || UUID_RE.test(memberId))
      ? memberId
      : "all";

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
      initialMemberId={parsedMemberId}
    />
  );
}
