"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Lock,
  Mail,
  RotateCw,
  ShieldCheck,
  User,
  Wallet,
  X,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { useI18n } from "@/components/providers/i18n-provider";
import { getSupabasePublicEnv } from "@/lib/env";
import { useMotion } from "@/lib/motion";
import {
  emailSchema,
  evaluatePasswordStrength,
  fullNameSchema,
  otpCodeSchema,
  passwordValueSchema,
} from "@/lib/validation/auth";
import { cn } from "@/lib/utils";

type AuthScreen = "login" | "signup" | "otp" | "forgot" | "success";
type VerificationKind = "signup" | "email" | "recovery";

interface ToastMessage {
  id: number;
  variant: "success" | "error";
  text: string;
}

interface AuthCardProps {
  initialMode?: "login" | "signup" | "forgot" | "magic" | "password";
  initialPasswordAction?: "signin" | "signup";
  initialErrorCode?: string | null;
  resetPinFlow?: boolean;
  redirectAfterLogin?: string;
}

const RESEND_SECONDS = 60;
const OTP_LENGTH = 6;

const INPUT_CLASS =
  "h-12 w-full rounded-[14px] border-[1.5px] border-input bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus:border-primary focus:bg-primary/5 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60";

const PRIMARY_BTN_CLASS =
  "mm-auth-press flex h-12 min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-60";

function LabelIconBadge({ children }: { children: React.ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-primary/12 text-primary"
    >
      {children}
    </span>
  );
}

export function AuthCard({
  initialMode = "login",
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
  const { isOff, isReduced } = useMotion();
  const { isConfigured } = getSupabasePublicEnv();
  const id = React.useId();

  const resolvedInitialScreen: AuthScreen =
    initialMode === "forgot"
      ? "forgot"
      : initialMode === "signup" ||
          (initialMode === "password" && initialPasswordAction === "signup")
        ? "signup"
        : "login";

  const initialBannerKey =
    initialErrorCode === "config"
      ? "auth.errors.supabaseMissing"
      : initialErrorCode === "auth_callback"
        ? "auth.errors.callbackFailed"
        : null;

  const [screen, setScreen] = React.useState<AuthScreen>(resolvedInitialScreen);
  const [slideDir, setSlideDir] = React.useState<"forward" | "backward">("forward");
  const [verificationType, setVerificationType] =
    React.useState<VerificationKind>("signup");

  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);

  const [otpDigits, setOtpDigits] = React.useState<string[]>(() =>
    Array(OTP_LENGTH).fill("")
  );
  const [focusedOtpIndex, setFocusedOtpIndex] = React.useState<number | null>(null);
  const [otpShaking, setOtpShaking] = React.useState(false);
  const shakeTimerRef = React.useRef<number | null>(null);
  const triggerOtpShake = React.useCallback(() => {
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
    }
    setOtpShaking(false);
    window.requestAnimationFrame(() => {
      setOtpShaking(true);
      shakeTimerRef.current = window.setTimeout(() => {
        setOtpShaking(false);
      }, 360);
    });
  }, []);
  const [otpCountdown, setOtpCountdown] = React.useState(RESEND_SECONDS);
  const [otpResendEpoch, setOtpResendEpoch] = React.useState(0);

  const [busy, setBusy] = React.useState(false);
  const [errorKey, setErrorKey] = React.useState<string | null>(initialBannerKey);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [toast, setToast] = React.useState<ToastMessage | null>(null);
  const [successSubtitleKey, setSuccessSubtitleKey] = React.useState<string>(
    "auth.welcomeWorkspace"
  );

  const otpInputRefs = React.useRef<(HTMLInputElement | null)[]>([]);
  const fullNameInputRef = React.useRef<HTMLInputElement | null>(null);
  const loginEmailInputRef = React.useRef<HTMLInputElement | null>(null);
  const forgotEmailInputRef = React.useRef<HTMLInputElement | null>(null);
  const successHeadingRef = React.useRef<HTMLHeadingElement | null>(null);
  const verifyInFlightRef = React.useRef(false);
  const lastAutoSubmittedCodeRef = React.useRef<string | null>(null);
  const redirectTimerRef = React.useRef<number | null>(null);

  const strength = React.useMemo(() => evaluatePasswordStrength(password), [password]);
  const otpValue = otpDigits.join("");
  const authModeTab: "login" | "signup" =
    screen === "signup" || (screen === "otp" && verificationType === "signup")
      ? "signup"
      : "login";

  const showToast = React.useCallback(
    (variant: "success" | "error", keyOrText: string) => {
      setToast({
        id: Date.now() + Math.floor(Math.random() * 1000),
        variant,
        text: keyOrText,
      });
    },
    []
  );

  React.useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  React.useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  // Real wall-clock 60-second countdown for OTP resend
  React.useEffect(() => {
    if (screen !== "otp") return;
    const deadline = Date.now() + RESEND_SECONDS * 1000;
    const tick = () => {
      setOtpCountdown(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    };
    tick();
    const idInterval = window.setInterval(tick, 250);
    return () => window.clearInterval(idInterval);
  }, [screen, otpResendEpoch]);

  const navigateAfterSuccess = React.useCallback(
    (dest: string, subtitleKey: string) => {
      setSuccessSubtitleKey(subtitleKey);
      setSlideDir("forward");
      setScreen("success");
      const delayMs = isOff || isReduced ? 150 : 750;
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
      redirectTimerRef.current = window.setTimeout(() => {
        router.push(dest);
        router.refresh();
      }, delayMs);
    },
    [isOff, isReduced, router]
  );

  // Move focus intentionally when switching steps horizontally
  const shouldFocusStepRef = React.useRef(false);
  React.useLayoutEffect(() => {
    if (!shouldFocusStepRef.current) return;
    shouldFocusStepRef.current = false;
    window.requestAnimationFrame(() => {
      if (screen === "otp") {
        otpInputRefs.current[0]?.focus({ preventScroll: true });
      } else if (screen === "signup") {
        fullNameInputRef.current?.focus({ preventScroll: true });
      } else if (screen === "login") {
        loginEmailInputRef.current?.focus({ preventScroll: true });
      } else if (screen === "forgot") {
        forgotEmailInputRef.current?.focus({ preventScroll: true });
      } else if (screen === "success") {
        successHeadingRef.current?.focus({ preventScroll: true });
      }
    });
  }, [screen]);

  const resolveErrorText = React.useCallback(
    (errCode?: string | null, fallbackKey = "auth.errors.authFailed") => {
      const key = errCode && errCode.startsWith("auth.") ? errCode : fallbackKey;
      return t(key);
    },
    [t]
  );

  const switchMode = (nextMode: "login" | "signup") => {
    if (busy) return;
    if (screen === nextMode) return;
    setErrorKey(null);
    setFieldErrors({});
    setSlideDir(nextMode === "signup" ? "forward" : "backward");
    setScreen(nextMode);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorKey(null);
    setFieldErrors({});

    const nextFieldErrors: Record<string, string> = {};
    const emailParsed = emailSchema.safeParse(email);
    if (!emailParsed.success) {
      nextFieldErrors.email =
        emailParsed.error.issues[0]?.message ?? "auth.errors.invalidEmail";
    }
    const passwordParsed = passwordValueSchema.safeParse(password);
    if (!passwordParsed.success) {
      nextFieldErrors.password =
        passwordParsed.error.issues[0]?.message ?? "auth.errors.passwordTooShort";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      const firstErr = nextFieldErrors.email ?? nextFieldErrors.password!;
      setErrorKey(firstErr);
      showToast("error", t(firstErr));
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: emailParsed.data,
          password: passwordParsed.data,
          redirectTo: postLoginTarget,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        redirectTo?: string;
      };
      if (!res.ok || !body.ok) {
        const msgKey = body.error ?? "auth.errors.invalidCredentials";
        setErrorKey(msgKey);
        showToast("error", resolveErrorText(msgKey, "auth.errors.invalidCredentials"));
        return;
      }

      showToast("success", t("auth.loginSuccessToast"));
      navigateAfterSuccess(body.redirectTo ?? postLoginTarget, "auth.welcomeWorkspace");
    } catch {
      setErrorKey("auth.errors.authFailed");
      showToast("error", t("auth.errors.authFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorKey(null);
    setFieldErrors({});

    const nextFieldErrors: Record<string, string> = {};
    const nameParsed = fullNameSchema.safeParse(fullName);
    if (!nameParsed.success) {
      nextFieldErrors.fullName =
        nameParsed.error.issues[0]?.message ?? "auth.errors.nameRequired";
    }
    const emailParsed = emailSchema.safeParse(email);
    if (!emailParsed.success) {
      nextFieldErrors.email =
        emailParsed.error.issues[0]?.message ?? "auth.errors.invalidEmail";
    }
    const passwordParsed = passwordValueSchema.safeParse(password);
    if (!passwordParsed.success) {
      nextFieldErrors.password =
        passwordParsed.error.issues[0]?.message ?? "auth.errors.passwordTooShort";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      const firstErr =
        nextFieldErrors.fullName ?? nextFieldErrors.email ?? nextFieldErrors.password!;
      setErrorKey(firstErr);
      showToast("error", t(firstErr));
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "signup",
          fullName: nameParsed.data,
          email: emailParsed.data,
          password: passwordParsed.data,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        verificationType?: VerificationKind;
      };
      if (!res.ok || !body.ok) {
        const msgKey = body.error ?? "auth.errors.sendFailed";
        setErrorKey(msgKey);
        showToast("error", resolveErrorText(msgKey, "auth.errors.sendFailed"));
        return;
      }

      setVerificationType(body.verificationType ?? "signup");
      setOtpDigits(Array(OTP_LENGTH).fill(""));
      lastAutoSubmittedCodeRef.current = null;
      setOtpCountdown(RESEND_SECONDS);
      setOtpResendEpoch((c) => c + 1);
      shouldFocusStepRef.current = true;
      setSlideDir("forward");
      setScreen("otp");
      showToast("success", t("auth.codeSentToast"));
    } catch {
      setErrorKey("auth.errors.sendFailed");
      showToast("error", t("auth.errors.sendFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorKey(null);
    setFieldErrors({});

    const emailParsed = emailSchema.safeParse(email);
    if (!emailParsed.success) {
      const key = emailParsed.error.issues[0]?.message ?? "auth.errors.invalidEmail";
      setFieldErrors({ email: key });
      setErrorKey(key);
      showToast("error", t(key));
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "recovery",
          email: emailParsed.data,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !body.ok) {
        const msgKey = body.error ?? "auth.errors.sendFailed";
        setErrorKey(msgKey);
        showToast("error", resolveErrorText(msgKey, "auth.errors.sendFailed"));
        return;
      }

      setVerificationType("recovery");
      setOtpDigits(Array(OTP_LENGTH).fill(""));
      lastAutoSubmittedCodeRef.current = null;
      setOtpCountdown(RESEND_SECONDS);
      setOtpResendEpoch((c) => c + 1);
      shouldFocusStepRef.current = true;
      setSlideDir("forward");
      setScreen("otp");
      showToast("success", t("auth.recoverySentToast"));
    } catch {
      setErrorKey("auth.errors.sendFailed");
      showToast("error", t("auth.errors.sendFailed"));
    } finally {
      setBusy(false);
    }
  };

  const submitOtpVerification = React.useCallback(
    async (codeToVerify: string) => {
      if (verifyInFlightRef.current || busy) return;

      const parsedOtp = otpCodeSchema.safeParse(codeToVerify);
      if (!parsedOtp.success) {
        setErrorKey("auth.errors.incompleteCode");
        triggerOtpShake();
        showToast("error", t("auth.errors.incompleteCode"));
        return;
      }

      verifyInFlightRef.current = true;
      setBusy(true);
      setErrorKey(null);
      try {
        const res = await fetch("/api/auth/verify-otp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            otp: parsedOtp.data,
            code: parsedOtp.data,
            verificationType,
            name: fullName.trim() || undefined,
            fullName: fullName.trim() || undefined,
            password: verificationType === "signup" && password ? password : undefined,
            redirectTo:
              verificationType === "recovery" ? "/reset-password" : postLoginTarget,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          success?: boolean;
          error?: string;
          redirectTo?: string;
        };
        if (!res.ok || (!body.ok && !body.success)) {
          const msgKey = body.error ?? "auth.errors.invalidCode";
          setErrorKey(msgKey);
          triggerOtpShake();
          showToast("error", resolveErrorText(msgKey, "auth.errors.invalidCode"));
          return;
        }

        showToast("success", t("auth.verifiedSuccessToast"));
        navigateAfterSuccess(
          body.redirectTo ??
            (verificationType === "recovery" ? "/reset-password" : postLoginTarget),
          "auth.welcomeWorkspace"
        );
      } catch {
        setErrorKey("auth.errors.verifyFailed");
        triggerOtpShake();
        showToast("error", t("auth.errors.verifyFailed"));
      } finally {
        verifyInFlightRef.current = false;
        setBusy(false);
      }
    },
    [
      busy,
      email,
      fullName,
      navigateAfterSuccess,
      password,
      postLoginTarget,
      resolveErrorText,
      showToast,
      t,
      triggerOtpShake,
      verificationType,
    ]
  );

  // Auto-submit once when all 6 digits are entered cleanly
  React.useEffect(() => {
    if (screen !== "otp" || otpValue.length !== OTP_LENGTH) {
      if (otpValue.length < OTP_LENGTH) {
        lastAutoSubmittedCodeRef.current = null;
      }
      return;
    }
    if (lastAutoSubmittedCodeRef.current === otpValue) return;
    lastAutoSubmittedCodeRef.current = otpValue;
    void submitOtpVerification(otpValue);
  }, [otpValue, screen, submitOtpVerification]);

  const handleOtpDigitChange = (index: number, raw: string) => {
    if (busy) return;
    const digits = raw.replace(/[^0-9]/g, "");
    setErrorKey(null);

    if (!digits) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = "";
        return next;
      });
      return;
    }

    if (digits.length > 1) {
      const next = [...otpDigits];
      let cursor = index;
      for (const ch of digits.slice(0, OTP_LENGTH - index)) {
        next[cursor] = ch;
        cursor += 1;
      }
      setOtpDigits(next);
      const focusIdx = Math.min(OTP_LENGTH - 1, cursor);
      otpInputRefs.current[focusIdx]?.focus();
      return;
    }

    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = digits;
      return next;
    });
    if (index < OTP_LENGTH - 1) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (busy) return;
    const pasted = e.clipboardData.getData("text").replace(/[^0-9]/g, "");
    if (!pasted) return;
    setErrorKey(null);

    // Full 6-digit code pasted into any box starts cleanly from slot 0
    const startIdx = pasted.length >= OTP_LENGTH ? 0 : index;
    const next = [...otpDigits];
    let lastFilled = startIdx;
    for (let i = 0; i < pasted.length && startIdx + i < OTP_LENGTH; i++) {
      next[startIdx + i] = pasted[i]!;
      lastFilled = startIdx + i;
    }
    setOtpDigits(next);
    const nextFocus = Math.min(OTP_LENGTH - 1, lastFilled + 1);
    otpInputRefs.current[nextFocus]?.focus();
  };

  const handleOtpKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (busy) return;
    if (e.key === "Backspace") {
      e.preventDefault();
      setErrorKey(null);
      if (otpDigits[index]) {
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index] = "";
          return next;
        });
      } else if (index > 0) {
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index - 1] = "";
          return next;
        });
        otpInputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      e.preventDefault();
      otpInputRefs.current[index + 1]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      otpInputRefs.current[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      otpInputRefs.current[OTP_LENGTH - 1]?.focus();
    }
  };

  const handleResendOtp = async () => {
    if (busy || otpCountdown > 0) return;
    setErrorKey(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "resend",
          email: email.trim(),
          verificationType,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !body.ok) {
        const msgKey = body.error ?? "auth.errors.resendFailed";
        setErrorKey(msgKey);
        showToast("error", resolveErrorText(msgKey, "auth.errors.resendFailed"));
        return;
      }

      setOtpDigits(Array(OTP_LENGTH).fill(""));
      lastAutoSubmittedCodeRef.current = null;
      setOtpCountdown(RESEND_SECONDS);
      setOtpResendEpoch((c) => c + 1);
      showToast("success", t("auth.codeResentToast"));
      otpInputRefs.current[0]?.focus();
    } catch {
      setErrorKey("auth.errors.resendFailed");
      showToast("error", t("auth.errors.resendFailed"));
    } finally {
      setBusy(false);
    }
  };

  const transitionClass =
    slideDir === "forward" ? "mm-auth-slide-forward" : "mm-auth-slide-backward";

  const strengthColorClass =
    strength.score <= 1
      ? "bg-expense"
      : strength.score === 2
        ? "bg-warning-bar"
        : strength.score === 3
          ? "bg-primary"
          : "bg-income";

  return (
    <div className="mx-auto flex w-full max-w-[440px] flex-col items-center gap-4">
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
          <div className="min-w-0 space-y-1">
            <p className="font-semibold">{t("common.setupNeeded")}</p>
            <p className="opacity-90">{t("common.setupHint")}</p>
          </div>
        </div>
      )}

      <div
        data-testid="auth-card"
        className="card-gold-surface w-full overflow-hidden rounded-[24px] bg-card/95 text-card-foreground backdrop-blur-md"
      >
        {/* Top brand bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary"
            >
              <Wallet className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="font-display truncate text-sm font-bold text-foreground">
                {APP_CONFIG.name}
              </p>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {screen === "otp"
                  ? t("auth.verificationLabel")
                  : t("auth.accountAccessLabel")}
              </p>
            </div>
          </div>

          {screen === "otp" && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-primary">
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t("auth.sixDigitBadge")}</span>
            </span>
          )}
        </div>

        {/* Full-pill spring-sliding Log In / Sign Up Switcher */}
        {(screen === "login" || screen === "signup") && (
          <div className="px-4 pt-4 sm:px-6">
            <div
              role="tablist"
              aria-label={t("auth.accountAccessLabel")}
              className="relative grid grid-cols-2 rounded-full border border-border bg-muted/85 p-1"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-primary shadow-sm transition-transform duration-300",
                  "ease-[var(--motion-spring-pop)]",
                  authModeTab === "signup" ? "translate-x-full" : "translate-x-0"
                )}
              />
              <button
                type="button"
                role="tab"
                aria-selected={authModeTab === "login"}
                disabled={busy}
                onClick={() => switchMode("login")}
                className={cn(
                  "mm-auth-press relative z-10 flex min-h-11 min-w-0 cursor-pointer items-center justify-center rounded-full px-3 text-sm font-semibold transition-colors",
                  authModeTab === "login"
                    ? "text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="truncate">{t("auth.tabLogin")}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authModeTab === "signup"}
                disabled={busy}
                onClick={() => switchMode("signup")}
                className={cn(
                  "mm-auth-press relative z-10 flex min-h-11 min-w-0 cursor-pointer items-center justify-center rounded-full px-3 text-sm font-semibold transition-colors",
                  authModeTab === "signup"
                    ? "text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="truncate">{t("auth.tabSignUp")}</span>
              </button>
            </div>
          </div>
        )}

        {/* Active Step Content with smooth horizontal slide-and-fade */}
        <div key={screen} className={cn("px-4 py-5 sm:px-6", transitionClass)}>
          {screen === "login" && (
            <form
              noValidate
              onSubmit={handleLoginSubmit}
              aria-busy={busy}
              className="space-y-4"
            >
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
                  {t("auth.loginTitle")}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("auth.loginSubtitle")}
                </p>
              </div>

              <div>
                <label
                  htmlFor={`${id}-login-email`}
                  className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                >
                  <LabelIconBadge>
                    <Mail className="size-3.5" />
                  </LabelIconBadge>
                  <span>{t("auth.emailLabel")}</span>
                </label>
                <input
                  ref={loginEmailInputRef}
                  id={`${id}-login-email`}
                  type="email"
                  name="email"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  value={email}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.email) || undefined}
                  aria-describedby={
                    fieldErrors.email ? `${id}-login-email-err` : undefined
                  }
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setErrorKey(null);
                    setFieldErrors((prev) => ({ ...prev, email: "" }));
                  }}
                  placeholder={t("auth.emailPlaceholder")}
                  className={cn(
                    INPUT_CLASS,
                    fieldErrors.email && "border-expense bg-expense-muted/50"
                  )}
                />
                {fieldErrors.email && (
                  <p
                    id={`${id}-login-email-err`}
                    className="mt-1.5 text-xs font-medium text-expense"
                  >
                    {t(fieldErrors.email)}
                  </p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`${id}-login-password`}
                    className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                  >
                    <LabelIconBadge>
                      <Lock className="size-3.5" />
                    </LabelIconBadge>
                    <span>{t("auth.passwordLabel")}</span>
                  </label>
                  <Link
                    href="/login?mode=forgot"
                    onClick={(e) => {
                      e.preventDefault();
                      setErrorKey(null);
                      setFieldErrors({});
                      shouldFocusStepRef.current = true;
                      setSlideDir("forward");
                      setScreen("forgot");
                    }}
                    className="mm-auth-press inline-flex min-h-9 items-center rounded-lg px-2 text-xs font-semibold text-primary underline underline-offset-4 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {t("auth.forgotPasswordLink")}
                  </Link>
                </div>
                <div className="relative flex items-center">
                  <input
                    id={`${id}-login-password`}
                    type={showPassword ? "text" : "password"}
                    name="password"
                    required
                    minLength={8}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    value={password}
                    disabled={busy}
                    aria-invalid={Boolean(fieldErrors.password) || undefined}
                    aria-describedby={
                      fieldErrors.password ? `${id}-login-pw-err` : undefined
                    }
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setErrorKey(null);
                      setFieldErrors((prev) => ({ ...prev, password: "" }));
                    }}
                    placeholder={t("auth.passwordPlaceholder")}
                    className={cn(
                      INPUT_CLASS,
                      "pr-12",
                      fieldErrors.password && "border-expense bg-expense-muted/50"
                    )}
                  />
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    aria-label={t("account.togglePasswordVisibility")}
                    onClick={() => setShowPassword((v) => !v)}
                    className="mm-auth-press absolute right-1.5 flex size-10 cursor-pointer items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p
                    id={`${id}-login-pw-err`}
                    className="mt-1.5 text-xs font-medium text-expense"
                  >
                    {t(fieldErrors.password)}
                  </p>
                )}
              </div>

              {errorKey && (
                <p
                  role="alert"
                  className="rounded-[14px] border border-expense/25 bg-expense-muted px-3.5 py-2.5 text-xs font-medium text-expense"
                >
                  {t(errorKey)}
                </p>
              )}

              <button type="submit" disabled={busy} className={PRIMARY_BTN_CLASS}>
                {busy ? (
                  <>
                    <LoaderCircle
                      aria-hidden="true"
                      className="size-4 motion-safe:animate-spin"
                    />
                    <span>{t("auth.signingIn")}</span>
                  </>
                ) : (
                  <>
                    <span>{t("auth.signInButton")}</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>
          )}

          {screen === "signup" && (
            <form
              noValidate
              onSubmit={handleSignUpSubmit}
              aria-busy={busy}
              className="space-y-4"
            >
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
                  {t("auth.signUpTitle")}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("auth.signUpSubtitle")}
                </p>
              </div>

              <div>
                <label
                  htmlFor={`${id}-signup-name`}
                  className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                >
                  <LabelIconBadge>
                    <User className="size-3.5" />
                  </LabelIconBadge>
                  <span>{t("auth.fullNameLabel")}</span>
                </label>
                <input
                  ref={fullNameInputRef}
                  id={`${id}-signup-name`}
                  type="text"
                  name="fullName"
                  required
                  maxLength={100}
                  autoComplete="name"
                  enterKeyHint="next"
                  value={fullName}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.fullName) || undefined}
                  aria-describedby={
                    fieldErrors.fullName ? `${id}-signup-name-err` : undefined
                  }
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setErrorKey(null);
                    setFieldErrors((prev) => ({ ...prev, fullName: "" }));
                  }}
                  placeholder={t("auth.fullNamePlaceholder")}
                  className={cn(
                    INPUT_CLASS,
                    fieldErrors.fullName && "border-expense bg-expense-muted/50"
                  )}
                />
                {fieldErrors.fullName && (
                  <p
                    id={`${id}-signup-name-err`}
                    className="mt-1.5 text-xs font-medium text-expense"
                  >
                    {t(fieldErrors.fullName)}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor={`${id}-signup-email`}
                  className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                >
                  <LabelIconBadge>
                    <Mail className="size-3.5" />
                  </LabelIconBadge>
                  <span>{t("auth.emailLabel")}</span>
                </label>
                <input
                  id={`${id}-signup-email`}
                  type="email"
                  name="email"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  value={email}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.email) || undefined}
                  aria-describedby={
                    fieldErrors.email ? `${id}-signup-email-err` : undefined
                  }
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setErrorKey(null);
                    setFieldErrors((prev) => ({ ...prev, email: "" }));
                  }}
                  placeholder={t("auth.emailPlaceholder")}
                  className={cn(
                    INPUT_CLASS,
                    fieldErrors.email && "border-expense bg-expense-muted/50"
                  )}
                />
                {fieldErrors.email && (
                  <p
                    id={`${id}-signup-email-err`}
                    className="mt-1.5 text-xs font-medium text-expense"
                  >
                    {t(fieldErrors.email)}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor={`${id}-signup-password`}
                  className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                >
                  <LabelIconBadge>
                    <Lock className="size-3.5" />
                  </LabelIconBadge>
                  <span>{t("auth.passwordLabel")}</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    id={`${id}-signup-password`}
                    type={showPassword ? "text" : "password"}
                    name="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    enterKeyHint="done"
                    value={password}
                    disabled={busy}
                    aria-invalid={Boolean(fieldErrors.password) || undefined}
                    aria-describedby={cn(
                      `${id}-strength-note`,
                      fieldErrors.password && `${id}-signup-pw-err`
                    )}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setErrorKey(null);
                      setFieldErrors((prev) => ({ ...prev, password: "" }));
                    }}
                    placeholder={t("auth.passwordPlaceholder")}
                    className={cn(
                      INPUT_CLASS,
                      "pr-12",
                      fieldErrors.password && "border-expense bg-expense-muted/50"
                    )}
                  />
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    aria-label={t("account.togglePasswordVisibility")}
                    onClick={() => setShowPassword((v) => !v)}
                    className="mm-auth-press absolute right-1.5 flex size-10 cursor-pointer items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                {/* Live Password Strength Indicator Bar */}
                <div id={`${id}-strength-note`} className="mt-2.5 space-y-1.5">
                  <div
                    role="progressbar"
                    aria-label={t("auth.strengthMeterAriaLabel")}
                    aria-valuemin={0}
                    aria-valuemax={4}
                    aria-valuenow={strength.score}
                    className="grid grid-cols-4 gap-1.5"
                  >
                    {[1, 2, 3, 4].map((segment) => (
                      <span
                        key={segment}
                        className={cn(
                          "h-1.5 rounded-full transition-colors duration-200",
                          strength.score >= segment ? strengthColorClass : "bg-muted"
                        )}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span
                      data-testid="password-strength-label"
                      className={cn(
                        "font-semibold",
                        strength.level === "empty"
                          ? "text-muted-foreground"
                          : strength.score <= 1
                            ? "text-expense"
                            : strength.score === 2
                              ? "text-warning"
                              : strength.score === 3
                                ? "text-primary"
                                : "text-income"
                      )}
                    >
                      {t(`auth.strengthLevels.${strength.level}`)}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {t("auth.strengthHint")}
                    </span>
                  </div>
                </div>

                {fieldErrors.password && (
                  <p
                    id={`${id}-signup-pw-err`}
                    className="mt-1.5 text-xs font-medium text-expense"
                  >
                    {t(fieldErrors.password)}
                  </p>
                )}
              </div>

              {errorKey && (
                <p
                  role="alert"
                  className="rounded-[14px] border border-expense/25 bg-expense-muted px-3.5 py-2.5 text-xs font-medium text-expense"
                >
                  {t(errorKey)}
                </p>
              )}

              <button type="submit" disabled={busy} className={PRIMARY_BTN_CLASS}>
                {busy ? (
                  <>
                    <LoaderCircle
                      aria-hidden="true"
                      className="size-4 motion-safe:animate-spin"
                    />
                    <span>{t("auth.sendingVerificationCode")}</span>
                  </>
                ) : (
                  <>
                    <span>{t("auth.sendVerificationCode")}</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>
          )}

          {screen === "otp" && (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void submitOtpVerification(otpValue);
              }}
              aria-busy={busy}
              className="space-y-5"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    <LabelIconBadge>
                      <ShieldCheck className="size-3.5" />
                    </LabelIconBadge>
                    <span>{t("auth.verificationLabel")}</span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setErrorKey(null);
                      setOtpDigits(Array(OTP_LENGTH).fill(""));
                      lastAutoSubmittedCodeRef.current = null;
                      shouldFocusStepRef.current = true;
                      setSlideDir("backward");
                      setScreen(verificationType === "recovery" ? "forgot" : "signup");
                    }}
                    className="mm-auth-press inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{t("auth.changeEmail")}</span>
                  </button>
                </div>

                <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
                  {t("auth.checkInboxTitle")}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {t("auth.checkInboxOtpSubtitle")}{" "}
                  <span className="break-all font-semibold text-foreground">
                    {email}
                  </span>
                </p>
              </div>

              <fieldset className="space-y-2.5 border-0 p-0">
                <legend className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {t("auth.orEnterCode", { length: OTP_LENGTH })}
                </legend>
                <p id={`${id}-otp-hint`} className="text-xs text-muted-foreground">
                  {t("auth.codeHint", { length: OTP_LENGTH })}
                </p>

                <div
                  onAnimationEnd={() => setOtpShaking(false)}
                  className={cn(
                    "grid grid-cols-6 gap-1.5 sm:gap-2",
                    otpShaking && "mm-shake"
                  )}
                >
                  {otpDigits.map((digit, idx) => {
                    const isActiveBox = focusedOtpIndex === idx;
                    const isErrorBox = Boolean(errorKey);
                    return (
                      <input
                        key={idx}
                        ref={(el) => {
                          otpInputRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={idx === 0 ? OTP_LENGTH : 1}
                        autoComplete={idx === 0 ? "one-time-code" : "off"}
                        enterKeyHint={idx === OTP_LENGTH - 1 ? "done" : "next"}
                        aria-label={t("auth.digitLabel", {
                          index: idx + 1,
                          length: OTP_LENGTH,
                        })}
                        aria-describedby={`${id}-otp-hint`}
                        aria-invalid={isErrorBox || undefined}
                        value={digit}
                        disabled={busy}
                        onFocus={() => setFocusedOtpIndex(idx)}
                        onBlur={() =>
                          setFocusedOtpIndex((cur) => (cur === idx ? null : cur))
                        }
                        onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                        onPaste={(e) => handleOtpPaste(idx, e)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className={cn(
                          "h-12 w-full min-w-0 rounded-[14px] border-[1.5px] text-center font-mono text-lg font-bold tabular-nums transition-all focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:h-13",
                          isErrorBox
                            ? "border-expense bg-expense-muted text-expense"
                            : isActiveBox
                              ? "border-primary bg-primary/8 text-foreground ring-2 ring-ring/25"
                              : digit
                                ? "mm-otp-pop border-primary/50 bg-accent/45 text-foreground"
                                : "border-input bg-background text-foreground"
                        )}
                      />
                    );
                  })}
                </div>
              </fieldset>

              {errorKey && (
                <p
                  role="alert"
                  className="rounded-[14px] border border-expense/25 bg-expense-muted px-3.5 py-2.5 text-xs font-medium text-expense"
                >
                  {t(errorKey)}
                </p>
              )}

              <button
                type="submit"
                disabled={busy || otpValue.length !== OTP_LENGTH}
                className={PRIMARY_BTN_CLASS}
              >
                {busy ? (
                  <>
                    <LoaderCircle
                      aria-hidden="true"
                      className="size-4 motion-safe:animate-spin"
                    />
                    <span>{t("auth.verifyingCode")}</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    <span>{t("auth.verifyCodeButton")}</span>
                  </>
                )}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <span className="text-muted-foreground">
                  {t("auth.autoSubmitHint")}
                </span>
                <button
                  type="button"
                  data-testid="resend-otp-btn"
                  disabled={busy || otpCountdown > 0}
                  onClick={() => void handleResendOtp()}
                  className={cn(
                    "mm-auth-press inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-3 font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    otpCountdown > 0 || busy
                      ? "cursor-not-allowed text-muted-foreground"
                      : "bg-primary/10 text-primary hover:bg-primary/15"
                  )}
                >
                  <RotateCw className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {otpCountdown > 0
                      ? t("auth.resendCodeIn", { seconds: otpCountdown })
                      : t("auth.resendCode")}
                  </span>
                </button>
              </div>
            </form>
          )}

          {screen === "forgot" && (
            <form
              noValidate
              onSubmit={handleForgotSubmit}
              aria-busy={busy}
              className="space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setErrorKey(null);
                    setFieldErrors({});
                    shouldFocusStepRef.current = true;
                    setSlideDir("backward");
                    setScreen("login");
                  }}
                  className="mm-auth-press inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("auth.backToLogin")}</span>
                </button>
              </div>

              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
                  {t("auth.forgotPasswordTitle")}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("auth.forgotPasswordSubtitle")}
                </p>
              </div>

              <div>
                <label
                  htmlFor={`${id}-forgot-email`}
                  className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                >
                  <LabelIconBadge>
                    <Mail className="size-3.5" />
                  </LabelIconBadge>
                  <span>{t("auth.emailLabel")}</span>
                </label>
                <input
                  ref={forgotEmailInputRef}
                  id={`${id}-forgot-email`}
                  type="email"
                  name="email"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  value={email}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.email) || undefined}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setErrorKey(null);
                    setFieldErrors({});
                  }}
                  placeholder={t("auth.emailPlaceholder")}
                  className={cn(
                    INPUT_CLASS,
                    fieldErrors.email && "border-expense bg-expense-muted/50"
                  )}
                />
              </div>

              {errorKey && (
                <p
                  role="alert"
                  className="rounded-[14px] border border-expense/25 bg-expense-muted px-3.5 py-2.5 text-xs font-medium text-expense"
                >
                  {t(errorKey)}
                </p>
              )}

              <button type="submit" disabled={busy} className={PRIMARY_BTN_CLASS}>
                {busy ? (
                  <>
                    <LoaderCircle
                      aria-hidden="true"
                      className="size-4 motion-safe:animate-spin"
                    />
                    <span>{t("auth.sendingVerificationCode")}</span>
                  </>
                ) : (
                  <>
                    <span>{t("auth.sendResetCode")}</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>
          )}

          {screen === "success" && (
            <div
              role="status"
              aria-live="polite"
              className="flex min-h-[250px] flex-col items-center justify-center py-6 text-center"
            >
              <div
                aria-hidden="true"
                className="mm-check-spring mb-5 flex size-16 items-center justify-center rounded-full bg-income-muted text-income ring-8 ring-income/12"
              >
                <Check className="size-8" strokeWidth={2.5} />
              </div>
              <h1
                ref={successHeadingRef}
                tabIndex={-1}
                className="font-display text-2xl font-bold tracking-tight text-foreground outline-none"
              >
                {t("auth.successTitle")}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {t(successSubtitleKey, { appName: APP_CONFIG.name })}
              </p>
              <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground">
                <CheckCircle2 className="size-3.5 text-income" aria-hidden="true" />
                <span>{t("auth.redirectingNote")}</span>
              </span>
            </div>
          )}

          {/* Legal footer inside auth card */}
          {screen !== "success" && (
            <p className="mt-5 border-t border-border pt-4 text-center text-xs text-muted-foreground">
              {t("auth.privacyNoticePrefix")}{" "}
              <Link
                href="/privacy"
                className="inline-flex min-h-10 items-center font-medium text-foreground underline underline-offset-4 hover:text-primary"
              >
                {t("auth.privacyLinkText")}
              </Link>{" "}
              {t("auth.termsAndSeparator")}{" "}
              <Link
                href="/terms"
                className="inline-flex min-h-10 items-center font-medium text-foreground underline underline-offset-4 hover:text-primary"
              >
                {t("auth.termsLinkText")}
              </Link>
            </p>
          )}
        </div>
      </div>

      {/* Floating Bottom Pill Toast */}
      {toast && (
        <div
          key={toast.id}
          role="status"
          aria-live={toast.variant === "error" ? "assertive" : "polite"}
          data-testid="auth-pill-toast"
          className={cn(
            "mm-pill-toast pb-safe fixed bottom-5 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2.5 rounded-full border px-4 py-2.5 text-xs font-semibold shadow-lg backdrop-blur-md",
            toast.variant === "error"
              ? "border-expense/40 bg-expense-muted/95 text-expense"
              : "border-income/40 bg-income-muted/95 text-income"
          )}
        >
          {toast.variant === "error" ? (
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 truncate">{toast.text}</span>
          <button
            type="button"
            aria-label={t("common.dismiss")}
            onClick={() => setToast(null)}
            className="mm-auth-press flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-background/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
