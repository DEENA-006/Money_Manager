import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { SettingsClient } from "@/components/settings/settings-client";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  return (
    <SettingsClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      initialSettings={ctx.settings}
    />
  );
}
