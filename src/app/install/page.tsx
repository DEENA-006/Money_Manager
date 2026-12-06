import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { InstallGuideClient } from "@/components/pwa/install-guide-client";

export const dynamic = "force-dynamic";

export default async function InstallPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: false });

  return (
    <InstallGuideClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      timezone={ctx.settings?.timezone ?? null}
      serverPalette={ctx.settings?.palette ?? null}
    />
  );
}
