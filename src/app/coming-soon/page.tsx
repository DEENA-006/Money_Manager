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
  "analytics",
  "reports",
  "support",
];

export default async function ComingSoonPage({
  searchParams,
}: {
  searchParams: Promise<{ feature?: string }>;
}) {
  const [{ feature }, ctx] = await Promise.all([
    searchParams,
    getAuthenticatedAppContext(),
  ]);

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
