"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, KeyRound, LoaderCircle, Lock } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { evaluatePasswordStrength, passwordValueSchema } from "@/lib/validation/auth";
import { cn } from "@/lib/utils";

export function ResetPasswordCard() {
  const { t } = useI18n();
  const router = useRouter();
  const id = React.useId();

  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [errorKey, setErrorKey] = React.useState<string | null>(null);

  const strength = React.useMemo(() => evaluatePasswordStrength(password), [password]);
  const strengthColorClass =
    strength.score <= 1
      ? "bg-expense"
      : strength.score === 2
        ? "bg-warning-bar"
        : strength.score === 3
          ? "bg-primary"
          : "bg-income";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorKey(null);

    const parsed = passwordValueSchema.safeParse(password);
    if (!parsed.success) {
      setErrorKey(parsed.error.issues[0]?.message ?? "auth.errors.passwordTooShort");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: parsed.data }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        redirectTo?: string;
      };
      if (!res.ok || !body.ok) {
        setErrorKey(body.error ?? "auth.errors.authFailed");
        return;
      }

      setDone(true);
      window.setTimeout(() => {
        router.push(body.redirectTo ?? "/");
        router.refresh();
      }, 650);
    } catch {
      setErrorKey("auth.errors.authFailed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[440px]">
      <div className="card-gold-surface w-full rounded-[24px] bg-card/95 p-5 text-card-foreground backdrop-blur-md sm:p-6">
        {done ? (
          <div role="status" className="flex flex-col items-center py-6 text-center">
            <span className="mm-check-spring mb-4 flex size-14 items-center justify-center rounded-full bg-income-muted text-income">
              <Check className="size-7" strokeWidth={2.5} aria-hidden="true" />
            </span>
            <h1 className="font-display text-xl font-bold text-foreground">
              {t("auth.passwordUpdatedSuccess")}
            </h1>
          </div>
        ) : (
          <form
            noValidate
            onSubmit={handleSubmit}
            aria-busy={busy}
            className="space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary"
              >
                <KeyRound className="size-4" />
              </span>
              <div>
                <h1 className="font-display text-xl font-bold text-foreground">
                  {t("auth.resetTitle")}
                </h1>
                <p className="text-xs text-muted-foreground">
                  {t("auth.resetSubtitle")}
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor={`${id}-reset-pw`}
                className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
              >
                <span
                  aria-hidden="true"
                  className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-primary/12 text-primary"
                >
                  <Lock className="size-3.5" />
                </span>
                <span>{t("auth.passwordLabel")}</span>
              </label>
              <div className="relative flex items-center">
                <input
                  id={`${id}-reset-pw`}
                  type={showPassword ? "text" : "password"}
                  name="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  enterKeyHint="done"
                  value={password}
                  disabled={busy}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorKey(null);
                  }}
                  placeholder={t("auth.passwordPlaceholder")}
                  className="h-12 w-full rounded-[14px] border-[1.5px] border-input bg-background px-3.5 pr-12 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus:border-primary focus:bg-primary/5 focus:outline-none"
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  aria-label={t("account.togglePasswordVisibility")}
                  onClick={() => setShowPassword((v) => !v)}
                  className="mm-auth-press absolute right-1.5 flex size-10 cursor-pointer items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                {[1, 2, 3, 4].map((seg) => (
                  <span
                    key={seg}
                    className={cn(
                      "h-1.5 rounded-full transition-colors duration-200",
                      strength.score >= seg ? strengthColorClass : "bg-muted"
                    )}
                  />
                ))}
              </div>
            </div>

            {errorKey && (
              <p
                role="alert"
                className="rounded-[14px] border border-expense/25 bg-expense-muted px-3.5 py-2.5 text-xs font-medium text-expense"
              >
                {t(errorKey.startsWith("auth.") ? errorKey : "auth.errors.authFailed")}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mm-auth-press flex h-12 min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              {busy && (
                <LoaderCircle
                  className="size-4 motion-safe:animate-spin"
                  aria-hidden="true"
                />
              )}
              <span>
                {busy ? t("auth.savingNewPassword") : t("auth.saveNewPassword")}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
