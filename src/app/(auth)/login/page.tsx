import { AppShell } from "@/components/layout/app-shell";
import { AuthCard } from "@/components/auth/auth-card";

function sanitizeNext(nextParam?: string): string | undefined {
  if (!nextParam || !nextParam.startsWith("/") || nextParam.startsWith("//")) {
    return undefined;
  }
  return nextParam;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reset_pin?: string; next?: string }>;
}) {
  const params = await searchParams;
  return (
    <AppShell>
      <div className="py-2 sm:py-6">
        <AuthCard
          initialMode="magic"
          initialPasswordAction="signin"
          initialErrorCode={params.error ?? null}
          resetPinFlow={params.reset_pin === "1"}
          redirectAfterLogin={sanitizeNext(params.next)}
        />
      </div>
    </AppShell>
  );
}
