import type { Metadata } from "next";
import { APP_CONFIG } from "@/config/app";
import { normalizeLocale, translate } from "@/lib/i18n";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { AccountClient } from "@/components/account/account-client";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await getAuthenticatedAppContext();
  const locale = normalizeLocale(ctx.settings?.language ?? APP_CONFIG.defaultLanguage);
  return {
    title: translate(locale, "account.pageTitle"),
  };
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ reauth?: string; email_notice?: string }>;
}) {
  const [ctx, params] = await Promise.all([
    getAuthenticatedAppContext({ requireAuthRedirect: true }),
    searchParams,
  ]);

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  return (
    <AccountClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      pendingNewEmail={ctx.pendingNewEmail}
      displayName={ctx.displayName}
      avatarUrl={ctx.avatarUrl}
      plan={ctx.plan}
      deletionRequestedAt={ctx.deletionRequestedAt}
      deletionScheduledFor={ctx.deletionScheduledFor}
      reauthSatisfied={ctx.reauthSatisfied}
      reauthMethod={ctx.reauthMethod}
      initialSettings={ctx.settings}
      initialReauthBanner={params.reauth === "1"}
      initialEmailStepNotice={params.email_notice === "step1"}
    />
  );
}
