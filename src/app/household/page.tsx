import type { Metadata } from "next";
import { APP_CONFIG } from "@/config/app";
import { normalizeLocale, translate } from "@/lib/i18n";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadDecisionWorkspaceProps } from "@/lib/decisions/server-data";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { HouseholdClient } from "@/components/household/household-client";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await getAuthenticatedAppContext();
  const locale = normalizeLocale(ctx.settings?.language ?? APP_CONFIG.defaultLanguage);
  return {
    title: translate(locale, "household.pageTitle"),
  };
}

export default async function HouseholdPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const supabase = await createSupabaseServerClient();
  const data = await loadDecisionWorkspaceProps(supabase, ctx.userId, ctx.settings);

  return (
    <HouseholdClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      initialSettings={ctx.settings}
      initialCategories={data.initialCategories}
      initialDecisions={data.initialDecisions}
    />
  );
}
