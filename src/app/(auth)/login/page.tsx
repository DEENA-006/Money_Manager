import { AppShell } from "@/components/layout/app-shell";
import { AuthCard } from "@/components/auth/auth-card";
import { sanitizeRelativeRedirectPath } from "@/lib/validation/auth";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    reset_pin?: string;
    next?: string;
    mode?: string;
  }>;
}) {
  const params = await searchParams;
  const initialMode =
    params.mode === "signup" ? "signup" : params.mode === "forgot" ? "forgot" : "login";

  return (
    <AppShell>
      <div className="py-2 sm:py-6">
        <AuthCard
          initialMode={initialMode}
          initialErrorCode={params.error ?? null}
          resetPinFlow={params.reset_pin === "1"}
          redirectAfterLogin={
            params.next ? sanitizeRelativeRedirectPath(params.next, "/") : undefined
          }
        />
      </div>
    </AppShell>
  );
}
