"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, KeyRound, Lock, LogOut, ShieldAlert } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { base64UrlToUint8Array, uint8ArrayToBase64Url } from "@/lib/security/base64url";
import { useI18n } from "@/components/providers/i18n-provider";

interface AppLockGateProps {
  isAuthenticated: boolean;
  initialLocked: boolean;
  appLockEnabled: boolean;
  biometricEnabled: boolean;
  timeoutSeconds: number;
  userEmail?: string | null;
  children: React.ReactNode;
}

export function AppLockGate({
  isAuthenticated,
  initialLocked,
  appLockEnabled,
  biometricEnabled,
  timeoutSeconds,
  userEmail,
  children,
}: AppLockGateProps) {
  const { t } = useI18n();
  const router = useRouter();

  const [locked, setLocked] = React.useState(
    Boolean(isAuthenticated && appLockEnabled && initialLocked)
  );
  const [liveEnabled, setLiveEnabled] = React.useState(appLockEnabled);
  const [liveBiometric, setLiveBiometric] = React.useState(biometricEnabled);
  const [liveTimeout, setLiveTimeout] = React.useState(timeoutSeconds);

  const [pinInput, setPinInput] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [showForgotConfirm, setShowForgotConfirm] = React.useState(false);

  const supportsWebAuthn = React.useSyncExternalStore(
    React.useCallback(() => () => {}, []),
    () =>
      typeof window !== "undefined" &&
      typeof window.PublicKeyCredential !== "undefined" &&
      Boolean(navigator.credentials?.get),
    () => false
  );

  // Sync live status so newly configured App Lock or server lock cookies are always respected
  React.useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    fetch("/api/security/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          body: {
            appLockEnabled?: boolean;
            biometricEnabled?: boolean;
            timeoutSeconds?: number;
            locked?: boolean;
          } | null
        ) => {
          if (!active || !body) return;
          setLiveEnabled(Boolean(body.appLockEnabled));
          setLiveBiometric(Boolean(body.biometricEnabled));
          if (typeof body.timeoutSeconds === "number") {
            setLiveTimeout(body.timeoutSeconds);
          }
          if (body.appLockEnabled && body.locked) {
            setLocked(true);
          }
        }
      )
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const lockNow = React.useCallback(() => {
    if (!isAuthenticated || !liveEnabled) return;
    setLocked(true);
    setPinInput("");
    setErrorMsg(null);
    if (typeof fetch === "function") {
      void fetch("/api/security/lock", {
        method: "POST",
        keepalive: true,
      }).catch(() => {});
    }
  }, [isAuthenticated, liveEnabled]);

  // Listen for custom status updates from SecuritySection
  React.useEffect(() => {
    const onConfigChanged = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | {
            appLockEnabled?: boolean;
            biometricEnabled?: boolean;
            timeoutSeconds?: number;
            lockNow?: boolean;
          }
        | undefined;
      if (!detail) return;
      if (detail.appLockEnabled !== undefined) setLiveEnabled(detail.appLockEnabled);
      if (detail.biometricEnabled !== undefined) {
        setLiveBiometric(detail.biometricEnabled);
      }
      if (detail.timeoutSeconds !== undefined) setLiveTimeout(detail.timeoutSeconds);
      if (detail.lockNow) {
        setLocked(true);
      } else if (detail.appLockEnabled === false) {
        setLocked(false);
      }
    };
    window.addEventListener("mm-app-lock-config", onConfigChanged);
    return () => window.removeEventListener("mm-app-lock-config", onConfigChanged);
  }, []);

  // Lock when app goes to background
  React.useEffect(() => {
    if (!isAuthenticated || !liveEnabled) return;
    const onVisChange = () => {
      if (document.visibilityState === "hidden") {
        lockNow();
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => document.removeEventListener("visibilitychange", onVisChange);
  }, [isAuthenticated, liveEnabled, lockNow]);

  // Auto-lock after configured period of user inactivity
  React.useEffect(() => {
    if (!isAuthenticated || !liveEnabled || locked || liveTimeout <= 0) return;
    let timer = window.setTimeout(() => {
      lockNow();
    }, liveTimeout * 1000);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        lockNow();
      }, liveTimeout * 1000);
    };

    const events = ["pointerdown", "keydown", "touchstart", "scroll"] as const;
    events.forEach((evt) =>
      window.addEventListener(evt, resetTimer, { passive: true })
    );
    return () => {
      window.clearTimeout(timer);
      events.forEach((evt) => window.removeEventListener(evt, resetTimer));
    };
  }, [isAuthenticated, liveEnabled, locked, liveTimeout, lockNow]);

  const handlePinUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!/^\d{4,8}$/.test(pinInput.trim())) {
      setErrorMsg(t("security.invalidPinFormat"));
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/security/pin/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      if (!res.ok) {
        setErrorMsg(t("security.incorrectPinError"));
        return;
      }
      setPinInput("");
      setLocked(false);
      router.refresh();
    } catch {
      setErrorMsg(t("security.incorrectPinError"));
    } finally {
      setBusy(false);
    }
  };

  const handleBiometricUnlock = async () => {
    if (!supportsWebAuthn) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const optRes = await fetch("/api/security/webauthn/authenticate", {
        cache: "no-store",
      });
      if (!optRes.ok) {
        setErrorMsg(t("security.biometricUnavailableError"));
        return;
      }
      const opts = (await optRes.json()) as {
        challenge: string;
        rpId: string;
        allowCredentials: Array<{ id: string; type: "public-key" }>;
      };

      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge: base64UrlToUint8Array(opts.challenge) as BufferSource,
          rpId: opts.rpId,
          allowCredentials: opts.allowCredentials.map((c) => ({
            id: base64UrlToUint8Array(c.id) as BufferSource,
            type: "public-key",
          })),
          userVerification: "preferred",
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!assertion) {
        setErrorMsg(t("security.biometricFailedError"));
        return;
      }

      const authResponse = assertion.response as AuthenticatorAssertionResponse;
      const verifyRes = await fetch("/api/security/webauthn/authenticate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credentialId: uint8ArrayToBase64Url(new Uint8Array(assertion.rawId)),
          authenticatorData: uint8ArrayToBase64Url(
            new Uint8Array(authResponse.authenticatorData)
          ),
          clientDataJSON: uint8ArrayToBase64Url(
            new Uint8Array(authResponse.clientDataJSON)
          ),
          signature: uint8ArrayToBase64Url(new Uint8Array(authResponse.signature)),
        }),
      });

      if (!verifyRes.ok) {
        setErrorMsg(t("security.biometricFailedError"));
        return;
      }
      setLocked(false);
      router.refresh();
    } catch {
      setErrorMsg(t("security.biometricFailedError"));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPinReauth = async () => {
    setBusy(true);
    try {
      await fetch("/api/security/lock", { method: "POST" }).catch(() => {});
      const supabase = createSupabaseBrowserClient();
      await supabase?.auth.signOut().catch(() => {});
      router.push("/login?reset_pin=1");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  if (isAuthenticated && liveEnabled && locked) {
    return (
      <div
        data-testid="app-lock-screen"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-lock-title"
        className="flex min-h-dvh w-full items-center justify-center bg-background px-4 py-8 text-foreground"
      >
        <div className="card-gold-surface w-full max-w-md space-y-5 rounded-3xl bg-card p-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
              <Lock className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h1 id="app-lock-title" className="font-display text-xl font-bold">
                {t("security.lockScreenTitle")}
              </h1>
              <p className="text-xs text-muted-foreground">
                {userEmail || t("security.lockScreenSubtitle")}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-2xl border border-border bg-muted/40 p-3 text-[11px] text-muted-foreground">
            <ShieldAlert
              className="mt-0.5 size-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <span>{t("security.appLockStorageWarning")}</span>
          </div>

          <form onSubmit={handlePinUnlock} className="space-y-3">
            <div>
              <label
                htmlFor="unlock-pin-input"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                {t("security.enterPinLabel")}
              </label>
              <input
                id="unlock-pin-input"
                type="password"
                inputMode="numeric"
                pattern="\d*"
                autoComplete="off"
                autoFocus
                value={pinInput}
                onChange={(e) =>
                  setPinInput(e.target.value.replace(/\D/g, "").slice(0, 8))
                }
                placeholder="••••"
                className="h-12 w-full rounded-xl border border-input bg-background px-4 text-center font-mono text-lg tracking-[0.4em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs font-medium text-expense">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="btn-gold-gradient flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-60"
            >
              <KeyRound className="size-4" aria-hidden="true" />
              <span>{t("security.unlockButton")}</span>
            </button>
          </form>

          {liveBiometric && supportsWebAuthn && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBiometricUnlock()}
              className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-background text-xs font-semibold hover:bg-muted disabled:opacity-60"
            >
              <Fingerprint className="size-4 text-primary" aria-hidden="true" />
              <span>{t("security.biometricUnlockButton")}</span>
            </button>
          )}

          <div className="border-t border-border pt-3 text-center">
            {!showForgotConfirm ? (
              <button
                type="button"
                onClick={() => setShowForgotConfirm(true)}
                className="min-h-10 cursor-pointer text-xs font-medium text-primary hover:underline"
              >
                {t("security.forgotPinButton")}
              </button>
            ) : (
              <div className="space-y-2 rounded-2xl border border-border bg-muted/40 p-3 text-left text-xs">
                <p className="text-muted-foreground">{t("security.forgotPinHint")}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleForgotPinReauth()}
                    className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground"
                  >
                    <LogOut className="size-3.5" aria-hidden="true" />
                    <span>{t("security.reloginByEmailButton")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowForgotConfirm(false)}
                    className="min-h-10 cursor-pointer rounded-xl border border-border px-3 text-xs font-medium"
                  >
                    {t("common.cancel")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
