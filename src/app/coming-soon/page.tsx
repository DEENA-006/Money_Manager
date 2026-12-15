import { redirect } from "next/navigation";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import {
  ComingSoonView,
  type ComingSoonFeature,
} from "@/components/dashboard/coming-soon-view";

export const dynamic = "force-dynamic";

const ALLOWED_FEATURES: readonly ComingSoonFeature[] = [
  "budget",
  "goals",
  "balance",
  "reports",
  "support",
];

export default async function ComingSoonPage({
  searchParams,
}: {
  searchParams: Promise<{ feature?: string }>;
}) {
  const { feature } = await searchParams;
  if (feature === "analytics") {
    redirect("/analytics");
  }
  if (feature === "budget") {
    redirect("/budget");
  }
  if (feature === "goals") {
    redirect("/goals");
  }
  if (feature === "balance") {
    redirect("/balance");
  }
  if (feature === "reports") {
    redirect("/reports");
  }
  if (feature === "calendar") {
    redirect("/calendar");
  }
  if (feature === "support" || feature === "help") {
    redirect("/help");
  }

  const ctx = await getAuthenticatedAppContext();

  const resolved: ComingSoonFeature =
    feature && ALLOWED_FEATURES.includes(feature as ComingSoonFeature)
      ? (feature as ComingSoonFeature)
      : "budget";

  return (
    <ComingSoonView
      feature={resolved}
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      displayName={ctx.displayName}
      timezone={ctx.settings?.timezone ?? null}
      serverPalette={ctx.settings?.palette ?? null}
    />
  );
}
