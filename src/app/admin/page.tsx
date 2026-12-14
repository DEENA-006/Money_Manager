import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { APP_CONFIG } from "@/config/app";
import { fetchOwnerAdminMetrics, isOwnerUser } from "@/lib/admin/owner";
import { normalizeLocale, translate } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { AdminClient } from "@/components/admin/admin-client";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const supabase = await createSupabaseServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!isOwnerUser(user)) {
    return { title: "Not found" };
  }
  const ctx = await getAuthenticatedAppContext();
  const locale = normalizeLocale(ctx.settings?.language ?? APP_CONFIG.defaultLanguage);
  return {
    title: translate(locale, "admin.pageTitle"),
  };
}

export default async function AdminPage() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    notFound();
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!isOwnerUser(user)) {
    notFound();
  }

  const [ctx, metrics] = await Promise.all([
    getAuthenticatedAppContext(),
    fetchOwnerAdminMetrics(),
  ]);

  if (!ctx.userId) {
    notFound();
  }

  return (
    <AdminClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      initialSettings={ctx.settings}
      initialMetrics={metrics}
    />
  );
}
