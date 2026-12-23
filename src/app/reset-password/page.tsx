import { AppShell } from "@/components/layout/app-shell";
import { ResetPasswordCard } from "@/components/auth/reset-password-card";

export default function ResetPasswordPage() {
  return (
    <AppShell>
      <div className="py-2 sm:py-6">
        <ResetPasswordCard />
      </div>
    </AppShell>
  );
}
