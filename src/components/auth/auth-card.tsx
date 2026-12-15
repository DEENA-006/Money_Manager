"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Mail,
  Wallet,
  AlertTriangle,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { useI18n } from "@/components/providers/i18n-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppOrigin, getSupabasePublicEnv } from "@/lib/env";
import {
  mapAuthErrorToKey,
  passwordSignInSchema,
  passwordSignUpSchema,
} from "@/lib/validation/auth";
import { MagicLinkOtpLogin } from "@/components/ui/magic-link-otp-login";

interface AuthCardProps {
  initialMode?: "magic" | "password";
  initialPasswordAction?: "signin" | "signup";
  initialErrorCode?: string | null;
  resetPinFlow?: boolean;
  redirectAfterLogin?: string;
}

export function AuthCard({
  initialMode = "magic",
  initialPasswordAction = "signin",
  initialErrorCode = null,
  resetPinFlow = false,
  redirectAfterLogin,
}: AuthCardProps) {
  const postLoginTarget = resetPinFlow
    ? "/security?reset_pin=1"
    : (redirectAfterLogin ?? "/");
  const { t } = useI18n();
  const router = useRouter();
  const { isConfigured } = getSupabasePublicEnv();
  const id = React.useId();

  const initialBannerKey =
    initialErrorCode === "config"
      ? "auth.errors.supabaseMissing"
      : initialErrorCode === "auth_callback"
        ? "auth.errors.callbackFailed"
        : null;

  const [authMethod, setAuthMethod] = React.useState<"magic" | "password">(initialMode);
  const [passwordAction, setPasswordAction] = React.useState<"signin" | "signup">(
    initialPasswordAction
  );
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [errorKey, setErrorKey] = React.useState<string | null>(initialBannerKey);
  const [noticeKey, setNoticeKey] = React.useState<string | null>(null);

  const handleSendMagicLink = async (targetEmail: string) => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      throw new Error("auth.errors.supabaseMissing");
    }
    const redirectTo = resetPinFlow
      ? `${getAppOrigin()}/auth/callback?next=${encodeURIComponent("/security?reset_pin=1")}`
      : redirectAfterLogin
        ? `${getAppOrigin()}/auth/callback?next=${encodeURIComponent(redirectAfterLogin)}`
        : `${getAppOrigin()}/auth/callback`;
    const { error: otpError } = await supabase.auth.signInWithOtp({
      email: targetEmail,
      options: {
        emailRedirectTo: redirectTo,
        shouldCreateUser: true,
      },
    });
    if (otpError) {
      throw new Error(mapAuthErrorToKey(otpError.message, "auth.errors.sendFailed"));
    }
  };

  const handleVerifyOtpCode = async (code: string): Promise<boolean> => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      throw new Error("auth.errors.supabaseMissing");
    }
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: code,
      type: "email",
    });
    if (verifyError) {
      return false;
    }
    router.push(postLoginTarget);
    router.refresh();
    return true;
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorKey(null);
    setNoticeKey(null);

    const parsed =
      passwordAction === "signin"
        ? passwordSignInSchema.safeParse({ email, password })
        : passwordSignUpSchema.safeParse({ email, password, confirmPassword });

    if (!parsed.success) {
      setErrorKey(parsed.error.issues[0]?.message ?? "auth.errors.authFailed");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setErrorKey("auth.errors.supabaseMissing");
      return;
    }

    setBusy(true);
    try {
      if (passwordAction === "signin") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: parsed.data.email,
          password: parsed.data.password,
        });
        if (signInError) {
          setErrorKey(mapAuthErrorToKey(signInError.message, "auth.errors.authFailed"));
          return;
        }
        router.push(postLoginTarget);
        router.refresh();
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: parsed.data.email,
          password: parsed.data.password,
          options: {
            emailRedirectTo: `${getAppOrigin()}/auth/callback`,
          },
        });
        if (signUpError) {
          setErrorKey(mapAuthErrorToKey(signUpError.message, "auth.errors.authFailed"));
          return;
        }
        if (data.session) {
          router.push(postLoginTarget);
          router.refresh();
        } else {
          setNoticeKey("auth.checkEmailConfirm");
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[420px] flex-col items-center gap-4">
      {resetPinFlow && (
        <div
          role="status"
          className="flex w-full items-start gap-2.5 rounded-2xl border border-primary/30 bg-accent p-3.5 text-xs font-medium text-accent-foreground"
        >
          <KeyRound
            className="mt-0.5 size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <span>{t("security.forgotPinHint")}</span>
        </div>
      )}

      {!isConfigured && (
        <div
          role="status"
          className="flex w-full items-start gap-3 rounded-2xl border border-warning/40 bg-warning-muted p-4 text-xs text-warning"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">{t("common.setupNeeded")}</p>
            <p className="opacity-90">{t("common.setupHint")}</p>
          </div>
        </div>
      )}

      {authMethod === "magic" ? (
        <MagicLinkOtpLogin
          email={email}
          onEmailChange={(val) => {
            setEmail(val);
            if (initialBannerKey) setErrorKey(null);
          }}
          error={authMethod === "magic" && errorKey ? t(errorKey) : undefined}
          appName={APP_CONFIG.name}
          logo={<Wallet className="size-4" />}
          onSendLink={handleSendMagicLink}
          onResend={handleSendMagicLink}
          onVerifyCode={handleVerifyOtpCode}
          onUsePassword={() => {
            setErrorKey(null);
            setNoticeKey(null);
            setAuthMethod("password");
          }}
        />
      ) : (
        <div className="card-gold-surface w-full rounded-3xl bg-card text-card-foreground">
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
            <span className="flex min-w-0 items-center gap-2.5 text-sm font-semibold">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
              >
                <Wallet className="size-4" />
              </span>
              <span className="font-display truncate font-bold">{APP_CONFIG.name}</span>
            </span>
            <span className="shrink-0 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground">
              {t("auth.badgePassword")}
            </span>
          </div>

          <div className="px-5 py-5 sm:px-6">
            <div
              aria-hidden="true"
              className="mb-4 flex size-12 items-center justify-center rounded-2xl border border-border bg-accent text-accent-foreground"
            >
              <KeyRound className="size-6" strokeWidth={1.75} />
            </div>

            <h1 className="font-display text-2xl font-bold tracking-tight">
              {passwordAction === "signin"
                ? t("auth.passwordSignInTitle")
                : t("auth.passwordSignUpTitle")}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {passwordAction === "signin"
                ? t("auth.passwordSignInSubtitle")
                : t("auth.passwordSignUpSubtitle")}
            </p>

            <form noValidate onSubmit={handlePasswordSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor={`${id}-pw-email`}
                  className="mb-1.5 block text-xs font-medium"
                >
                  {t("auth.emailLabel")}
                </label>
                <input
                  id={`${id}-pw-email`}
                  type="email"
                  name="email"
                  required
                  autoComplete="email"
                  value={email}
                  disabled={busy}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("auth.emailPlaceholder")}
                  className="h-12 w-full rounded-xl border border-input bg-background px-3.5 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div>
                <label
                  htmlFor={`${id}-pw-password`}
                  className="mb-1.5 block text-xs font-medium"
                >
                  {t("auth.passwordLabel")}
                </label>
                <div className="relative flex items-center">
                  <input
                    id={`${id}-pw-password`}
                    type={showPassword ? "text" : "password"}
                    name="password"
                    required
                    minLength={8}
                    autoComplete={
                      passwordAction === "signin" ? "current-password" : "new-password"
                    }
                    value={password}
                    disabled={busy}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t("auth.passwordPlaceholder")}
                    className="h-12 w-full rounded-xl border border-input bg-background px-3.5 pr-12 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    aria-label={t("account.togglePasswordVisibility")}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-1 flex size-10 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {passwordAction === "signup" && (
                <div>
                  <label
                    htmlFor={`${id}-pw-confirm`}
                    className="mb-1.5 block text-xs font-medium"
                  >
                    {t("auth.confirmPasswordLabel")}
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id={`${id}-pw-confirm`}
                      type={showConfirmPassword ? "text" : "password"}
                      name="confirmPassword"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      disabled={busy}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder={t("auth.passwordPlaceholder")}
                      className="h-12 w-full rounded-xl border border-input bg-background px-3.5 pr-12 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <button
                      type="button"
                      aria-pressed={showConfirmPassword}
                      aria-label={t("account.togglePasswordVisibility")}
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      className="absolute right-1 flex size-10 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {errorKey && (
                <p
                  role="alert"
                  className="rounded-xl bg-expense-muted px-3 py-2 text-xs font-medium text-expense"
                >
                  {t(errorKey)}
                </p>
              )}

              {noticeKey && (
                <p
                  role="status"
                  className="rounded-xl bg-income-muted px-3 py-2 text-xs font-medium text-income"
                >
                  {t(noticeKey)}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="btn-gold-gradient flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {busy && (
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-4 motion-safe:animate-spin"
                  />
                )}
                <span>
                  {busy
                    ? passwordAction === "signin"
                      ? t("auth.signingIn")
                      : t("auth.creatingAccount")
                    : passwordAction === "signin"
                      ? t("auth.signInButton")
                      : t("auth.createAccountButton")}
                </span>
              </button>
            </form>

            <div className="mt-4 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setErrorKey(null);
                  setNoticeKey(null);
                  setPasswordAction((prev) =>
                    prev === "signin" ? "signup" : "signin"
                  );
                }}
                className="min-h-11 cursor-pointer rounded-xl px-3 text-xs font-medium text-foreground underline underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {passwordAction === "signin"
                  ? t("auth.needAccount")
                  : t("auth.haveAccount")}
              </button>

              <button
                type="button"
                onClick={() => {
                  setErrorKey(null);
                  setNoticeKey(null);
                  setAuthMethod("magic");
                }}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Mail className="size-3.5" aria-hidden="true" />
                <span>{t("auth.useMagicLinkInstead")}</span>
              </button>
            </div>

            <p className="mt-3 text-center text-xs text-muted-foreground">
              {t("auth.privacyNoticePrefix")}{" "}
              <Link
                href="/privacy"
                className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 hover:text-primary"
              >
                {t("auth.privacyLinkText")}
              </Link>{" "}
              {t("auth.termsAndSeparator")}{" "}
              <Link
                href="/terms"
                className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 hover:text-primary"
              >
                {t("auth.termsLinkText")}
              </Link>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
