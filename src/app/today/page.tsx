import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { TodayClient } from "@/components/transactions/today-client";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  return (
    <TodayClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      initialSettings={ctx.settings}
      hasHousehold={ctx.hasHousehold}
    />
  );
}
