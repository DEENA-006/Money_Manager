import { AppShell } from "@/components/layout/app-shell";
import { AuthCard } from "@/components/auth/auth-card";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reset_pin?: string }>;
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
        />
      </div>
    </AppShell>
  );
}
