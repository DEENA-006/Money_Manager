import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { LocalCategory } from "@/lib/offline/db";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";
import { ImportClient } from "@/components/import/import-client";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  const supabase = await createSupabaseServerClient();
  let initialCategories: LocalCategory[] = [];

  if (supabase) {
    const { data } = await supabase
      .from("categories")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    initialCategories = (data ?? []) as LocalCategory[];
  }

  return (
    <ImportClient
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      initialSettings={ctx.settings}
      initialCategories={initialCategories}
    />
  );
}
