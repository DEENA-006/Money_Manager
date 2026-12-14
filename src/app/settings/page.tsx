import type { Metadata } from "next";
import { APP_CONFIG } from "@/config/app";
import { normalizeLocale, translate } from "@/lib/i18n";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { SettingsClient } from "@/components/settings/settings-client";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { getTelegramBotUsername, isTelegramRemindersEnabled } from "@/lib/telegram/bot";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await getAuthenticatedAppContext();
  const locale = normalizeLocale(ctx.settings?.language ?? APP_CONFIG.defaultLanguage);
  return {
    title: translate(locale, "nav.settings"),
  };
}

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
      userPlan={ctx.plan}
      telegramFeatureEnabled={isTelegramRemindersEnabled()}
      telegramBotUsername={getTelegramBotUsername()}
    />
  );
}
