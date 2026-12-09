import type { Metadata } from "next";
import { APP_CONFIG } from "@/config/app";
import { normalizeLocale, translate } from "@/lib/i18n";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { SecurityClient } from "@/components/security/security-client";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await getAuthenticatedAppContext();
  const locale = normalizeLocale(ctx.settings?.language ?? APP_CONFIG.defaultLanguage);
  return {
    title: translate(locale, "security.pageTitle"),
  };
}

export default async function SecurityPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  return (
    <SecurityClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      initialSettings={ctx.settings}
      canResetPinViaReauth={ctx.canResetPinViaReauth}
    />
  );
}
