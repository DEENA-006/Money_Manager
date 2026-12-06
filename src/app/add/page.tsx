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

  const validDate =
    params.date && isoDateSchema.safeParse(params.date).success ? params.date : null;

  return (
    <QuickAddClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      initialSettings={ctx.settings}
      hasHousehold={ctx.hasHousehold}
      initialDate={validDate}
    />
  );
}
