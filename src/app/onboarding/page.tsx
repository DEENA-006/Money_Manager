import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { SetupRequiredNotice } from "@/components/layout/setup-required-notice";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const ctx = await getAuthenticatedAppContext({ requireAuthRedirect: true });

  if (!ctx.userId) {
    return <SetupRequiredNotice />;
  }

  return (
    <OnboardingWizard
      userId={ctx.userId}
      userEmail={ctx.userEmail}
      initialSettings={ctx.settings}
    />
  );
}
