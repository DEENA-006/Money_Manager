import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { HelpGuideClient } from "@/components/help/help-guide-client";

export const dynamic = "force-dynamic";

export default async function HelpPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: false });

  return (
    <HelpGuideClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      timezone={ctx.settings?.timezone ?? null}
      serverPalette={ctx.settings?.palette ?? null}
    />
  );
}
