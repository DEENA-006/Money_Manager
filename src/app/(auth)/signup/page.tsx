import { AppShell } from "@/components/layout/app-shell";
import { AuthCard } from "@/components/auth/auth-card";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  return (
    <AppShell>
      <div className="py-2 sm:py-6">
        <AuthCard
          initialMode="password"
          initialPasswordAction="signup"
          initialErrorCode={params.error ?? null}
        />
      </div>
    </AppShell>
  );
}
