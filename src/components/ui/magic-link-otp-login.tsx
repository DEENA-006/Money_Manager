"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  KeyRound,
  LoaderCircle,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { magicLinkFormSchema, otpCodeSchema } from "@/lib/validation/auth";

export type MagicLinkStep = "email" | "code" | "success";
export type MagicLinkStatus = "idle" | "sending" | "verifying" | "error";

export type MagicLinkOtpLoginProps = {
  email?: string;
  defaultEmail?: string;
  onEmailChange?: (email: string) => void;
  step?: MagicLinkStep;
  defaultStep?: MagicLinkStep;
  onStepChange?: (step: MagicLinkStep) => void;
  onSendLink?: (email: string) => Promise<void> | void;
  onVerifyCode?: (code: string) => Promise<boolean | void> | boolean | void;
  status?: MagicLinkStatus;
  error?: string;
  resendSeconds?: number;
  codeLength?: number;
  onResend?: (email: string) => Promise<void> | void;
  onUsePassword?: () => void;
  code?: string;
  defaultCode?: string;
  onCodeChange?: (code: string) => void;
  appName: string;
  logo?: React.ReactNode;
  className?: string;
};

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";
const EASE = "cubic-bezier(.22,1,.36,1)";
const digitsOnly = (value: string, length: number) =>
  value.replace(/[^0-9]/g, "").slice(0, length);

function Envelope() {
  return (
    <div
      data-envelope
      aria-hidden="true"
      className="relative mx-auto h-[78px] w-[88px]"
      style={{ perspective: 400 }}
    >
      <div className="absolute left-2 top-7 h-12 w-[72px] rounded-lg border border-border bg-muted" />
      <div
        data-envelope-flap
        className="absolute left-2 top-7 h-8 w-[72px] origin-top bg-primary/20"
        style={{
          clipPath: "polygon(0 0, 100% 0, 50% 100%)",
          transform: "rotateX(180deg)",
        }}
      />
      <div
        data-envelope-paper
        className="absolute left-[19px] top-6 flex h-[50px] w-[50px] flex-col items-center gap-1.5 rounded-md border border-border bg-card pt-2 shadow-sm"
        style={{ transform: "translateY(-10px)" }}
      >
        <span
          data-envelope-check
          className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
        >
          <Check className="size-3" strokeWidth={2.5} />
        </span>
        <span className="h-0.5 w-6 rounded bg-primary/25" />
        <span className="h-0.5 w-4 rounded bg-primary/15" />
      </div>
      <svg
        viewBox="0 0 74 50"
        className="absolute left-[7px] top-[27px] h-[50px] w-[74px] text-muted"
        fill="currentColor"
      >
        <path d="M1 2 37 26 73 2v39a8 8 0 0 1-8 8H9a8 8 0 0 1-8-8Z" />
        <path
          d="m1 2 36 24L73 2M1 40l24-17m48 17L49 23"
          className="text-border"
          fill="none"
          stroke="currentColor"
        />
      </svg>
    </div>
  );
}

/**
 * Adapted from 21st.dev "Magic Link and OTP Code Login Form" (dhxwhy)
 * https://21st.dev/r/dhxwhy/magic-link-otp-login
 */
export function MagicLinkOtpLogin({
  email,
  defaultEmail = "",
  onEmailChange,
  step,
  defaultStep = "email",
  onStepChange,
  onSendLink,
  onVerifyCode,
  status,
  error,
  resendSeconds = 30,
  codeLength = 6,
  onResend,
  onUsePassword,
  code,
  defaultCode = "",
  onCodeChange,
  appName,
  logo,
  className = "",
}: MagicLinkOtpLoginProps) {
  const { t } = useI18n();
  const id = React.useId();
  const length = Number.isFinite(codeLength)
    ? Math.min(8, Math.max(4, Math.floor(codeLength)))
    : 6;
  const cooldown = Number.isFinite(resendSeconds)
    ? Math.max(0, Math.ceil(resendSeconds))
    : 30;

  const [localEmail, setLocalEmail] = React.useState(defaultEmail);
  const [localStep, setLocalStep] = React.useState(defaultStep);
  const [localCode, setLocalCode] = React.useState(defaultCode);
  const [localStatus, setLocalStatus] = React.useState<MagicLinkStatus>("idle");
  const [localError, setLocalError] = React.useState("");
  const [remaining, setRemaining] = React.useState(cooldown);
  const [resends, setResends] = React.useState(0);
  const [reduced, setReduced] = React.useState(true);

  const root = React.useRef<HTMLDivElement | null>(null);
  const inputs = React.useRef<(HTMLInputElement | null)[]>([]);
  const mounted = React.useRef(false);
  const request = React.useRef(0);
  const pending = React.useRef(false);
  const submitted = React.useRef<string | null>(null);
  const focusNext = React.useRef(false);

  const value = email ?? localEmail;
  const currentStep = step ?? localStep;
  const currentCode = digitsOnly(code ?? localCode, length);
  const currentStatus = status ?? localStatus;
  const message = error ?? localError;
  const busy =
    currentStatus === "sending" ||
    currentStatus === "verifying" ||
    localStatus === "sending" ||
    localStatus === "verifying";
  const failed = currentStatus === "error" || !!message;

  React.useEffect(() => {
    mounted.current = true;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => {
      mounted.current = false;
      request.current += 1;
      pending.current = false;
      media.removeEventListener("change", update);
    };
  }, []);

  React.useEffect(() => {
    if (currentStep !== "code") return;
    const deadline = Date.now() + cooldown * 1000;
    const timer = window.setInterval(() => {
      setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 250);
    return () => window.clearInterval(timer);
  }, [currentStep, cooldown, resends]);

  React.useLayoutEffect(() => {
    if (!focusNext.current || !root.current) return;
    focusNext.current = false;
    const target =
      currentStep === "code"
        ? inputs.current[0]
        : root.current.querySelector(currentStep === "email" ? "input" : "h1");
    (target as HTMLElement | null)?.focus({ preventScroll: true });
  }, [currentStep]);

  React.useLayoutEffect(() => {
    if (reduced || !root.current) return;
    const animations: Animation[] = [];
    const animate = (selector: string, frames: Keyframe[], duration: number) => {
      const node = root.current?.querySelector(selector);
      if (node && typeof node.animate === "function") {
        animations.push(node.animate(frames, { duration, easing: EASE }));
      }
    };
    if (currentStep !== "email") {
      animate(
        "[data-step-body]",
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        260
      );
    }
    if (currentStep === "code") {
      animate(
        "[data-envelope-flap]",
        [{ transform: "rotateX(0deg)" }, { transform: "rotateX(180deg)" }],
        540
      );
      animate(
        "[data-envelope-paper]",
        [{ transform: "translateY(14px)" }, { transform: "translateY(-10px)" }],
        680
      );
    }
    return () => animations.forEach((animation) => animation.cancel());
  }, [currentStep, reduced]);

  const changeStep = React.useCallback(
    (next: MagicLinkStep) => {
      focusNext.current =
        focusNext.current || !!root.current?.contains(document.activeElement);
      request.current += 1;
      pending.current = false;
      submitted.current = null;
      setLocalStatus("idle");
      setLocalError("");
      if (next === "code") {
        setRemaining(cooldown);
      }
      if (step === undefined) setLocalStep(next);
      onStepChange?.(next);
    },
    [cooldown, onStepChange, step]
  );

  const changeCode = React.useCallback(
    (next: string) => {
      const clean = digitsOnly(next, length);
      if (clean !== currentCode) submitted.current = null;
      if (code === undefined) setLocalCode(clean);
      setLocalError("");
      if (!busy) setLocalStatus("idle");
      onCodeChange?.(clean);
    },
    [busy, code, currentCode, length, onCodeChange]
  );

  const deliver = async (resend: boolean) => {
    const callback = resend ? onResend : onSendLink;
    if (!callback || busy || pending.current || (resend && remaining > 0)) return;
    const parsedEmail = magicLinkFormSchema.safeParse({ email: value });
    if (!parsedEmail.success) {
      const firstKey =
        parsedEmail.error.issues[0]?.message ?? "auth.errors.invalidEmail";
      setLocalError(t(firstKey));
      setLocalStatus("error");
      return;
    }
    focusNext.current = !!root.current?.contains(document.activeElement);
    pending.current = true;
    const token = ++request.current;
    setLocalStatus("sending");
    setLocalError("");
    try {
      await callback(parsedEmail.data.email);
      if (!mounted.current || token !== request.current) return;
      changeCode("");
      if (resend) {
        setRemaining(cooldown);
        setResends((count) => count + 1);
      } else {
        changeStep("code");
      }
    } catch (err) {
      if (!mounted.current || token !== request.current) return;
      const errKey =
        err instanceof Error && err.message.startsWith("auth.")
          ? err.message
          : resend
            ? "auth.errors.resendFailed"
            : "auth.errors.sendFailed";
      setLocalError(t(errKey));
      setLocalStatus("error");
    } finally {
      if (mounted.current && token === request.current) {
        pending.current = false;
        setLocalStatus((current) => (current === "error" ? current : "idle"));
      }
    }
  };

  React.useEffect(() => {
    if (currentCode.length !== length) {
      submitted.current = null;
      return;
    }
    if (
      currentStep !== "code" ||
      busy ||
      pending.current ||
      !onVerifyCode ||
      submitted.current === currentCode
    ) {
      return;
    }
    let cancelled = false;
    const verify = async () => {
      if (cancelled || pending.current || submitted.current === currentCode) return;
      const parsedOtp = otpCodeSchema.safeParse(currentCode);
      if (!parsedOtp.success) {
        setLocalError(t("auth.errors.invalidCode"));
        setLocalStatus("error");
        return;
      }
      submitted.current = currentCode;
      pending.current = true;
      focusNext.current = !!root.current?.contains(document.activeElement);
      const token = ++request.current;
      setLocalError("");
      setLocalStatus("verifying");
      try {
        const result = await onVerifyCode(parsedOtp.data);
        if (!mounted.current || token !== request.current) return;
        if (result === true) changeStep("success");
        if (result === false) {
          setLocalError(t("auth.errors.invalidCode"));
          setLocalStatus("error");
        }
      } catch (err) {
        if (!mounted.current || token !== request.current) return;
        const errKey =
          err instanceof Error && err.message.startsWith("auth.")
            ? err.message
            : "auth.errors.verifyFailed";
        setLocalError(t(errKey));
        setLocalStatus("error");
      } finally {
        if (mounted.current && token === request.current) {
          pending.current = false;
          setLocalStatus((current) => (current === "error" ? current : "idle"));
        }
      }
    };
    queueMicrotask(() => {
      void verify();
    });
    return () => {
      cancelled = true;
    };
  }, [currentCode, length, currentStep, busy, onVerifyCode, changeStep, t]);

  const putDigits = (text: string, index: number) => {
    if (busy) return;
    const clean = digitsOnly(text, length);
    if (!clean) return;
    const start = clean.length === length ? 0 : Math.min(index, currentCode.length);
    const next = (
      currentCode.slice(0, start) +
      clean +
      currentCode.slice(start + clean.length)
    ).slice(0, length);
    changeCode(next);
    inputs.current[Math.min(start + clean.length, length - 1)]?.focus();
  };

  const codeKey = (event: React.KeyboardEvent, index: number) => {
    if (busy) return;
    if (event.key === "Backspace") {
      event.preventDefault();
      const target = currentCode[index] ? index : Math.max(0, index - 1);
      changeCode(currentCode.slice(0, target) + currentCode.slice(target + 1));
      inputs.current[Math.max(0, index - 1)]?.focus();
    } else if (event.key === "Delete") {
      event.preventDefault();
      changeCode(currentCode.slice(0, index) + currentCode.slice(index + 1));
    } else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? length - 1
            : Math.max(
                0,
                Math.min(length - 1, index + (event.key === "ArrowLeft" ? -1 : 1))
              );
      inputs.current[next]?.focus();
    }
  };

  const stepLabels = [t("auth.stepEmail"), t("auth.stepCode"), t("auth.stepDone")];

  return (
    <div
      ref={root}
      data-slot="magic-link-otp-login"
      data-step={currentStep}
      data-status={currentStatus}
      className={`card-gold-surface w-full max-w-[420px] rounded-3xl bg-card text-card-foreground ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
        <span className="flex min-w-0 items-center gap-2.5 text-sm font-semibold">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
          >
            {logo ?? <KeyRound className="size-4" />}
          </span>
          <span className="font-display truncate font-bold">{appName}</span>
        </span>
        <span className="max-w-full rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground">
          {t("auth.badgePasswordless")}
        </span>
      </div>

      <div data-step-body key={currentStep} className="px-4 py-5 sm:px-6">
        {currentStep === "email" ? (
          <form
            aria-labelledby={`${id}-title`}
            aria-busy={busy}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void deliver(false);
            }}
          >
            <div
              aria-hidden="true"
              className="mb-4 flex size-12 items-center justify-center rounded-2xl border border-border bg-accent text-accent-foreground"
            >
              <Mail className="size-6" strokeWidth={1.75} />
            </div>
            <h1
              id={`${id}-title`}
              className="font-display text-2xl font-bold leading-tight tracking-tight"
            >
              {t("auth.magicTitle")}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {t("auth.magicSubtitle")}
            </p>
            <label
              htmlFor={`${id}-email`}
              className="mb-2 mt-5 block text-xs font-medium text-foreground"
            >
              {t("auth.emailLabel")}
            </label>
            <input
              id={`${id}-email`}
              type="email"
              name="email"
              required
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={value}
              disabled={busy}
              onChange={(event) => {
                setLocalEmail(event.target.value);
                onEmailChange?.(event.target.value);
                setLocalError("");
                setLocalStatus("idle");
              }}
              placeholder={t("auth.emailPlaceholder")}
              aria-invalid={failed || undefined}
              aria-describedby={failed ? `${id}-error` : undefined}
              className={`h-12 w-full rounded-xl border border-input bg-background px-3.5 text-sm placeholder:text-muted-foreground disabled:opacity-60 ${FOCUS}`}
            />
            <button
              type="submit"
              disabled={busy || !onSendLink}
              className={`btn-gold-gradient mt-3 flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`}
            >
              {busy ? (
                <>
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-4 motion-safe:animate-spin"
                  />
                  <span>{t("auth.sendingLink")}</span>
                </>
              ) : (
                <>
                  <span>{t("auth.sendMagicLink")}</span>
                  <ArrowRight aria-hidden="true" className="size-4" />
                </>
              )}
            </button>
            {failed && (
              <p
                id={`${id}-error`}
                role="alert"
                className="mt-3 rounded-xl bg-expense-muted px-3 py-2 text-xs font-medium text-expense"
              >
                {message || t("auth.errors.sendFailed")}
              </p>
            )}
          </form>
        ) : currentStep === "code" ? (
          <div aria-busy={busy}>
            <Envelope />
            <h1
              id={`${id}-title`}
              className="font-display mt-2 text-center text-2xl font-bold leading-tight tracking-tight"
            >
              {t("auth.checkInboxTitle")}
            </h1>
            <p className="mt-1 text-center text-xs leading-5 text-muted-foreground">
              {t("auth.checkInboxSubtitle")}
            </p>
            <p
              data-sent-email
              className="mt-0.5 break-all text-center text-sm font-medium"
            >
              {value}
            </p>

            <div className="mb-3 mt-4 flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span id={`${id}-code-label`} className="text-xs text-muted-foreground">
                {t("auth.orEnterCode", { length })}
              </span>
              <span className="h-px flex-1 bg-border" />
            </div>

            <div
              data-code-fields
              role="group"
              aria-labelledby={`${id}-code-label`}
              aria-describedby={`${id}-code-hint${failed ? ` ${id}-error` : ""}`}
              className="grid gap-2"
              style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}
            >
              {Array.from({ length }, (_, index) => (
                <input
                  key={index}
                  ref={(node) => {
                    inputs.current[index] = node;
                  }}
                  data-code-index={index}
                  type="text"
                  inputMode="numeric"
                  autoComplete={index === 0 ? "one-time-code" : "off"}
                  pattern="[0-9]*"
                  name={`code-${index + 1}`}
                  aria-label={t("auth.digitLabel", { index: index + 1, length })}
                  aria-invalid={failed || undefined}
                  value={currentCode[index] ?? ""}
                  disabled={busy}
                  onFocus={(event) => event.target.select()}
                  onKeyDown={(event) => codeKey(event, index)}
                  onChange={(event) => {
                    if (!event.target.value) {
                      changeCode(
                        currentCode.slice(0, index) + currentCode.slice(index + 1)
                      );
                    } else {
                      putDigits(event.target.value, index);
                    }
                  }}
                  onPaste={(event) => {
                    event.preventDefault();
                    putDigits(event.clipboardData.getData("text"), index);
                  }}
                  className={`h-13 min-w-0 rounded-xl border bg-background text-center font-mono text-xl font-medium text-foreground caret-primary disabled:opacity-70 ${
                    failed
                      ? "border-destructive ring-1 ring-destructive"
                      : currentCode[index]
                        ? "border-primary ring-1 ring-primary/40"
                        : "border-input"
                  } ${FOCUS}`}
                />
              ))}
            </div>
            <p id={`${id}-code-hint`} className="sr-only">
              {t("auth.codeHint", { length })}
            </p>

            <div className="flex min-h-9 items-center justify-center pt-2 text-center text-xs">
              {failed ? (
                <p
                  id={`${id}-error`}
                  role="alert"
                  className="rounded-lg bg-expense-muted px-2.5 py-1 font-medium text-expense"
                >
                  {message || t("auth.errors.invalidCode")}
                </p>
              ) : (
                <p className="flex items-center gap-1.5 text-muted-foreground">
                  {currentStatus === "verifying" ? (
                    <>
                      <LoaderCircle
                        aria-hidden="true"
                        className="size-3.5 motion-safe:animate-spin"
                      />
                      <span>{t("auth.verifyingCode")}</span>
                    </>
                  ) : (
                    <span>{t("auth.autoSubmitHint")}</span>
                  )}
                </p>
              )}
            </div>

            <div className="mt-2 flex items-center justify-between gap-3 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  changeCode("");
                  changeStep("email");
                }}
                className={`min-h-11 cursor-pointer rounded-lg px-2 text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground disabled:opacity-50 ${FOCUS}`}
              >
                {t("auth.changeEmail")}
              </button>
              <button
                data-resend
                type="button"
                disabled={remaining > 0 || busy || !onResend}
                onClick={() => void deliver(true)}
                className={`min-h-11 cursor-pointer rounded-lg px-2 font-medium tabular-nums disabled:cursor-not-allowed disabled:text-muted-foreground ${FOCUS}`}
              >
                {currentStatus === "sending"
                  ? t("auth.sendingLink")
                  : remaining > 0
                    ? t("auth.resendIn", { seconds: remaining })
                    : t("auth.resend")}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-[240px] flex-col items-center justify-center py-4 text-center">
            <div
              aria-hidden="true"
              className="mb-5 flex size-16 items-center justify-center rounded-full bg-accent text-primary ring-8 ring-primary/10"
            >
              <Check className="size-8" strokeWidth={2} />
            </div>
            <h1
              id={`${id}-title`}
              tabIndex={-1}
              className="text-2xl font-semibold tracking-tight outline-none"
            >
              {t("auth.successTitle")}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {t("auth.welcomeWorkspace", { appName })}
            </p>
            <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
              <span>{t("auth.emailVerified")}</span>
            </span>
          </div>
        )}

        {onUsePassword && currentStep !== "success" && (
          <button
            type="button"
            disabled={busy}
            onClick={onUsePassword}
            className={`mx-auto mt-3 flex min-h-11 max-w-full flex-wrap cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-center text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50 ${FOCUS}`}
          >
            <KeyRound className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("auth.usePasswordInstead")}</span>
          </button>
        )}

        <p className="mt-4 text-center text-xs text-muted-foreground">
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

      <ol
        aria-label={t("auth.progressLabel")}
        className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-border px-4 py-3 sm:px-5"
      >
        {(["email", "code", "success"] as const).map((item, index) => {
          const active = currentStep === item;
          const done = index < ["email", "code", "success"].indexOf(currentStep);
          return (
            <li
              key={item}
              aria-current={active ? "step" : undefined}
              className={`flex items-center gap-1.5 text-xs ${
                active || done ? "font-medium text-foreground" : "text-muted-foreground"
              }`}
            >
              <span
                className={`flex size-5 items-center justify-center rounded-full text-[10px] font-semibold ${
                  active || done
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {done ? <Check className="size-3" aria-hidden="true" /> : index + 1}
              </span>
              <span>{stepLabels[index]}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
