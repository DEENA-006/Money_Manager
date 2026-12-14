"use client";

import * as React from "react";
import Link from "next/link";
import {
  CloudUpload,
  Download,
  FileJson,
  FileSpreadsheet,
  Fingerprint,
  HardDriveDownload,
  LoaderCircle,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  parseWorkspaceBackupFile,
  prepareBackupRestorePreview,
  type BackupRestorePreview,
  type WorkspaceBackupPayload,
} from "@/lib/backup/backup";
import { getLocalDb, type LocalSettings } from "@/lib/offline/db";
import { base64UrlToUint8Array, uint8ArrayToBase64Url } from "@/lib/security/base64url";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { WidgetError } from "@/components/dashboard/shared-card-chrome";
import { LazyHonestProgressBar } from "@/components/motion/lazy-celebration";
import type { ProgressStepItem } from "@/components/motion/honest-progress";
import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface SecurityCredentialRow {
  id: string;
  device_label: string | null;
  created_at: string;
}

interface CloudBackupRow {
  id: string;
  source: "manual" | "weekly_cron";
  file_name: string;
  file_size: number;
  created_at: string;
}

export function SecuritySection({
  userId,
  userEmail,
  workspace,
  canResetPinViaReauth = false,
  variant = "section",
}: {
  userId: string;
  userEmail: string | null;
  workspace: ReturnType<typeof useWorkspaceData>;
  canResetPinViaReauth?: boolean;
  variant?: "section" | "page";
}) {
  const { t } = useI18n();
  const { isOff, isReduced } = useMotion();
  const settings = workspace.settings;
  const currency = settings?.currency ?? "INR";

  const [appLockEnabled, setAppLockEnabled] = React.useState(
    Boolean(settings?.app_lock_enabled)
  );
  const [pinSet, setPinSet] = React.useState(Boolean(settings?.app_lock_pin_set));
  const [biometricEnabled, setBiometricEnabled] = React.useState(
    Boolean(settings?.app_lock_biometric_enabled)
  );
  const [timeoutSeconds, setTimeoutSeconds] = React.useState<0 | 60 | 300 | 900 | 1800>(
    settings?.app_lock_timeout_seconds ?? 300
  );
  const [weeklyBackupEnabled, setWeeklyBackupEnabled] = React.useState(
    Boolean(settings?.weekly_backup_enabled)
  );
  const [credentials, setCredentials] = React.useState<SecurityCredentialRow[]>([]);
  const [cloudBackups, setCloudBackups] = React.useState<CloudBackupRow[]>([]);
  const [reauthEligible, setReauthEligible] = React.useState(canResetPinViaReauth);

  const [currentPin, setCurrentPin] = React.useState("");
  const [newPin, setNewPin] = React.useState("");
  const [confirmPin, setConfirmPin] = React.useState("");
  const [securityMsg, setSecurityMsg] = React.useState<string | null>(null);
  const [securityErr, setSecurityErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  // Restore preview state
  const [restorePayload, setRestorePayload] =
    React.useState<WorkspaceBackupPayload | null>(null);
  const [restorePreview, setRestorePreview] =
    React.useState<BackupRestorePreview | null>(null);
  const [restoreMsg, setRestoreMsg] = React.useState<string | null>(null);
  const [restoreErr, setRestoreErr] = React.useState<string | null>(null);

  // Privacy deletion state
  const [deleteConfirmText, setDeleteConfirmText] = React.useState("");
  const [deleteErr, setDeleteErr] = React.useState<string | null>(null);
  const [deleteDone, setDeleteDone] = React.useState(false);
  const [statusError, setStatusError] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [pinShaking, setPinShaking] = React.useState(false);
  const pinShakeTimerRef = React.useRef<number | null>(null);
  const [backupProgress, setBackupProgress] = React.useState<{
    title: string;
    steps: ProgressStepItem[];
    percent: number;
  } | null>(null);

  React.useEffect(
    () => () => {
      if (pinShakeTimerRef.current !== null) {
        window.clearTimeout(pinShakeTimerRef.current);
      }
    },
    []
  );

  const triggerPinShake = React.useCallback(() => {
    if (isOff) return;
    setPinShaking(false);
    window.requestAnimationFrame(() => {
      setPinShaking(true);
      if (pinShakeTimerRef.current !== null) {
        window.clearTimeout(pinShakeTimerRef.current);
      }
      pinShakeTimerRef.current = window.setTimeout(() => setPinShaking(false), 340);
    });
  }, [isOff]);

  const webAuthnSupported = React.useSyncExternalStore(
    React.useCallback(() => () => {}, []),
    () =>
      typeof window !== "undefined" &&
      typeof window.PublicKeyCredential !== "undefined" &&
      Boolean(navigator.credentials?.create),
    () => false
  );

  React.useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/security/status", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("status"))))
        .catch(() => null),
      fetch("/api/backup/cloud", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([sec, cloud]) => {
      if (!active) return;
      if (!sec) {
        setStatusError(true);
      } else {
        setStatusError(false);
        setAppLockEnabled(Boolean(sec.appLockEnabled));
        setPinSet(Boolean(sec.pinSet));
        setBiometricEnabled(Boolean(sec.biometricEnabled));
        if (typeof sec.timeoutSeconds === "number") {
          setTimeoutSeconds(sec.timeoutSeconds);
        }
        if (typeof sec.weeklyBackupEnabled === "boolean") {
          setWeeklyBackupEnabled(sec.weeklyBackupEnabled);
        }
        if (typeof sec.canResetViaReauth === "boolean") {
          setReauthEligible(sec.canResetViaReauth);
        }
        if (Array.isArray(sec.credentials)) setCredentials(sec.credentials);
      }
      if (cloud && Array.isArray(cloud.backups)) {
        setCloudBackups(cloud.backups);
      }
    });
    return () => {
      active = false;
    };
  }, [reloadNonce]);

  const notifyLockGate = (patch: {
    appLockEnabled?: boolean;
    biometricEnabled?: boolean;
    timeoutSeconds?: number;
    lockNow?: boolean;
  }) => {
    window.dispatchEvent(new CustomEvent("mm-app-lock-config", { detail: patch }));
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityMsg(null);
    setSecurityErr(null);

    if (!/^\d{4,8}$/.test(newPin.trim())) {
      setSecurityErr(t("security.invalidPinFormat"));
      triggerPinShake();
      return;
    }
    if (newPin.trim() !== confirmPin.trim()) {
      setSecurityErr(t("security.pinMismatchError"));
      triggerPinShake();
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/security/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: newPin.trim(),
          currentPin: currentPin.trim() || undefined,
          timeoutSeconds,
          resetViaReauth: reauthEligible,
        }),
      });
      if (!res.ok) {
        setSecurityErr(t("security.pinSaveError"));
        triggerPinShake();
        return;
      }
      setPinSet(true);
      setAppLockEnabled(true);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setSecurityMsg(t("security.pinSavedToast"));
      notifyLockGate({ appLockEnabled: true, timeoutSeconds });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateTimeout = async (nextSec: 0 | 60 | 300 | 900 | 1800) => {
    setTimeoutSeconds(nextSec);
    setSecurityErr(null);
    setSecurityMsg(null);
    if (!pinSet) return;
    const res = await fetch("/api/security/pin", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app_lock_timeout_seconds: nextSec }),
    });
    if (res.ok) {
      notifyLockGate({ timeoutSeconds: nextSec });
      setSecurityMsg(t("security.timeoutUpdatedToast"));
    }
  };

  const handleToggleLockEnabled = async (nextEnabled: boolean) => {
    setSecurityErr(null);
    setSecurityMsg(null);
    if (nextEnabled && !pinSet) {
      setSecurityErr(t("security.setPinFirstError"));
      return;
    }
    if (!nextEnabled && !currentPin.trim() && !reauthEligible) {
      setSecurityErr(t("security.enterCurrentPinToDisable"));
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/security/pin", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          app_lock_enabled: nextEnabled,
          currentPin: currentPin.trim() || undefined,
          disableResetViaReauth: reauthEligible,
        }),
      });
      if (!res.ok) {
        setSecurityErr(t("security.pinSaveError"));
        return;
      }
      setAppLockEnabled(nextEnabled);
      setCurrentPin("");
      notifyLockGate({ appLockEnabled: nextEnabled });
      setSecurityMsg(
        nextEnabled ? t("security.lockEnabledToast") : t("security.lockDisabledToast")
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterBiometric = async () => {
    if (!webAuthnSupported) return;
    setSecurityErr(null);
    setSecurityMsg(null);
    setBusy(true);
    try {
      const optRes = await fetch("/api/security/webauthn/register", {
        cache: "no-store",
      });
      if (!optRes.ok) {
        setSecurityErr(t("security.biometricRegisterError"));
        return;
      }
      const opts = (await optRes.json()) as {
        challenge: string;
        rp: { name: string; id: string };
        user: { id: string; name: string; displayName: string };
        excludeCredentials: Array<{ id: string; type: "public-key" }>;
      };

      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge: base64UrlToUint8Array(opts.challenge) as BufferSource,
          rp: opts.rp,
          user: {
            id: new TextEncoder().encode(opts.user.id),
            name: opts.user.name,
            displayName: opts.user.displayName,
          },
          pubKeyCredParams: [
            { alg: -7, type: "public-key" },
            { alg: -257, type: "public-key" },
          ],
          authenticatorSelection: {
            userVerification: "preferred",
          },
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!cred) {
        setSecurityErr(t("security.biometricRegisterError"));
        return;
      }

      const attResp = cred.response as AuthenticatorAttestationResponse;
      const spki = attResp.getPublicKey?.();
      if (!spki) {
        setSecurityErr(t("security.biometricRegisterError"));
        return;
      }

      const spkiBase64 = btoa(String.fromCharCode(...new Uint8Array(spki)));
      const regRes = await fetch("/api/security/webauthn/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credentialId: uint8ArrayToBase64Url(new Uint8Array(cred.rawId)),
          publicKeySpkiBase64: spkiBase64,
          clientDataJSON: uint8ArrayToBase64Url(new Uint8Array(attResp.clientDataJSON)),
          deviceLabel: navigator.userAgent.slice(0, 80) || "Passkey",
        }),
      });
      if (!regRes.ok) {
        setSecurityErr(t("security.biometricRegisterError"));
        return;
      }
      const body = (await regRes.json()) as { credential: SecurityCredentialRow };
      setCredentials((prev) => [body.credential, ...prev]);
      setBiometricEnabled(true);
      notifyLockGate({ biometricEnabled: true });
      setSecurityMsg(t("security.biometricRegisteredToast"));
    } catch {
      setSecurityErr(t("security.biometricRegisterError"));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveBiometric = async (credId: string) => {
    const res = await fetch(`/api/security/webauthn/register?id=${credId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      const next = credentials.filter((c) => c.id !== credId);
      setCredentials(next);
      if (next.length === 0) {
        setBiometricEnabled(false);
        notifyLockGate({ biometricEnabled: false });
      }
    }
  };

  const handleToggleWeeklyBackup = async (enabled: boolean) => {
    setWeeklyBackupEnabled(enabled);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weekly_backup_enabled: enabled }),
    });
    if (res.ok && workspace.settings) {
      workspace.setSettings({
        ...workspace.settings,
        weekly_backup_enabled: enabled,
      } as LocalSettings);
    }
  };

  const handleSaveCloudSnapshot = async () => {
    setBusy(true);
    setBackupProgress({
      title: t("motion.progressTitle"),
      percent: 45,
      steps: [
        { id: "prep", label: t("motion.stepPreparingBackup"), status: "active" },
        { id: "totals", label: t("motion.stepCalculatingTotals"), status: "pending" },
      ],
    });
    try {
      const res = await fetch("/api/backup/cloud", { method: "POST" });
      if (res.ok) {
        setBackupProgress({
          title: t("motion.progressTitle"),
          percent: 85,
          steps: [
            { id: "prep", label: t("motion.stepPreparingBackup"), status: "done" },
            {
              id: "totals",
              label: t("motion.stepCalculatingTotals"),
              status: "active",
            },
          ],
        });
        const listRes = await fetch("/api/backup/cloud", { cache: "no-store" });
        if (listRes.ok) {
          const data = (await listRes.json()) as { backups: CloudBackupRow[] };
          setCloudBackups(data.backups);
        }
      }
    } finally {
      setBackupProgress(null);
      setBusy(false);
    }
  };

  const handleDownloadCloudBackup = async (backupId: string) => {
    const res = await fetch(`/api/backup/cloud?downloadId=${backupId}`, {
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = (await res.json()) as { signedUrl: string | null; fileName: string };
    if (data.signedUrl) {
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleRestoreFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setRestoreErr(null);
    setRestoreMsg(null);
    setBackupProgress({
      title: t("motion.progressTitle"),
      percent: 30,
      steps: [
        { id: "read", label: t("motion.stepReadingFile"), status: "active" },
        { id: "dup", label: t("motion.stepCheckingDuplicates"), status: "pending" },
      ],
    });
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseWorkspaceBackupFile({
        fileName: file.name,
        buffer: buf,
        defaultCurrency: currency,
      });
      setBackupProgress({
        title: t("motion.progressTitle"),
        percent: 80,
        steps: [
          { id: "read", label: t("motion.stepReadingFile"), status: "done" },
          { id: "dup", label: t("motion.stepCheckingDuplicates"), status: "active" },
        ],
      });
      const preview = prepareBackupRestorePreview({
        backup: parsed,
        existingTransactions: workspace.transactions.filter(
          (tx) => tx.user_id === userId
        ),
        existingCategories: workspace.categories.filter((c) => c.user_id === userId),
        existingShortcuts: workspace.shortcuts.filter((s) => s.user_id === userId),
        existingGoals: workspace.goals.filter((g) => g.user_id === userId),
        existingBudgets: workspace.budgets.filter((b) => b.user_id === userId),
        currency,
      });
      setRestorePayload(parsed);
      setRestorePreview(preview);
    } catch {
      setRestorePayload(null);
      setRestorePreview(null);
      setRestoreErr(t("security.backupInvalidFileError"));
    } finally {
      setBackupProgress(null);
    }
  };

  const handleCommitRestore = async () => {
    if (!restorePayload) return;
    setBusy(true);
    setRestoreErr(null);
    setRestoreMsg(null);
    setBackupProgress({
      title: t("motion.progressTitle"),
      percent: 40,
      steps: [
        { id: "restore", label: t("motion.stepRestoringBackup"), status: "active" },
        { id: "totals", label: t("motion.stepCalculatingTotals"), status: "pending" },
      ],
    });
    try {
      const res = await fetch("/api/backup/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: restorePayload }),
      });
      if (!res.ok) {
        setRestoreErr(t("security.restoreFailedError"));
        return;
      }
      setBackupProgress({
        title: t("motion.progressTitle"),
        percent: 85,
        steps: [
          { id: "restore", label: t("motion.stepRestoringBackup"), status: "done" },
          { id: "totals", label: t("motion.stepCalculatingTotals"), status: "active" },
        ],
      });
      const data = (await res.json()) as {
        added: {
          transactions: number;
          categories: number;
          goals: number;
          budgets: number;
        };
        skipped: { transactions: number };
      };
      setRestoreMsg(
        t("security.restoreSuccessToast", {
          added: data.added.transactions,
          skipped: data.skipped.transactions,
        })
      );
      setRestorePayload(null);
      setRestorePreview(null);
      await workspace.reload();
    } finally {
      setBackupProgress(null);
      setBusy(false);
    }
  };

  const handleDeleteAllMyData = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteErr(null);
    if (deleteConfirmText.trim() !== "DELETE") {
      setDeleteErr(t("security.deleteConfirmationMismatch"));
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/privacy/delete-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: deleteConfirmText.trim() }),
      });
      if (!res.ok) {
        setDeleteErr(t("security.deleteFailedError"));
        return;
      }
      const db = getLocalDb();
      await db.transaction(
        "rw",
        [
          db.transactions,
          db.shortcuts,
          db.dailyLogs,
          db.summaryCache,
          db.budgets,
          db.goals,
          db.plannedExpenses,
          db.loans,
          db.billsDues,
          db.outbox,
        ],
        async () => {
          await db.transactions.where("user_id").equals(userId).delete();
          await db.shortcuts.where("user_id").equals(userId).delete();
          await db.dailyLogs.where("user_id").equals(userId).delete();
          await db.summaryCache.where("user_id").equals(userId).delete();
          await db.budgets.where("user_id").equals(userId).delete();
          await db.goals.where("user_id").equals(userId).delete();
          await db.plannedExpenses.where("user_id").equals(userId).delete();
          await db.loans.where("user_id").equals(userId).delete();
          await db.billsDues.where("user_id").equals(userId).delete();
          await db.outbox.where("user_id").equals(userId).delete();
        }
      );
      setDeleteDone(true);
      setDeleteConfirmText("");
      notifyLockGate({ appLockEnabled: false });
      await workspace.reload();
    } finally {
      setBusy(false);
    }
  };

  const isPage = variant === "page";
  const WrapperTag = isPage ? "div" : "section";

  return (
    <WrapperTag
      id="security"
      aria-labelledby={isPage ? undefined : "security-section-heading"}
      className={cn(
        isPage
          ? "grid w-full min-w-0 grid-cols-1 gap-5 lg:grid-cols-12"
          : "card-gold-surface space-y-5 rounded-3xl bg-card p-4 sm:p-5"
      )}
    >
      {!isPage && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="security-section-heading" className="text-base font-semibold">
              {t("security.title")}
            </h2>
            <p className="text-xs text-muted-foreground">{t("security.subtitle")}</p>
          </div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <Lock className="size-4" aria-hidden="true" />
          </span>
        </div>
      )}

      {statusError && (
        <div className={cn(isPage && "lg:col-span-12")}>
          <WidgetError
            message={t("security.loadError")}
            retryLabel={t("common.retry")}
            onRetry={() => {
              setStatusError(false);
              setReloadNonce((n) => n + 1);
            }}
          />
        </div>
      )}

      {/* 1. APP LOCK */}
      <section
        aria-label={t("security.appLockTitle")}
        className={cn(
          "space-y-3",
          isPage
            ? "card-soft-surface w-full min-w-0 rounded-[18px] bg-card p-5 sm:p-6 lg:col-span-6"
            : "rounded-2xl border border-border bg-background/60 p-4"
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">{t("security.appLockTitle")}</h3>
            <p className="text-xs text-muted-foreground">{userEmail ?? ""}</p>
          </div>
          {appLockEnabled && (
            <button
              type="button"
              onClick={() => notifyLockGate({ lockNow: true })}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold hover:bg-muted"
            >
              <Lock className="size-3.5 text-primary" aria-hidden="true" />
              <span>{t("security.lockNowButton")}</span>
            </button>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
          <ShieldAlert
            className="mt-0.5 size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <span>{t("security.appLockStorageWarning")}</span>
        </div>

        {reauthEligible && pinSet && (
          <p className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground">
            {t("security.reauthResetBanner")}
          </p>
        )}

        <form
          onSubmit={handleSavePin}
          className={cn(
            "grid min-w-0 gap-3 rounded-xl sm:grid-cols-3",
            pinShaking && (isReduced ? "mm-error-cue" : "mm-shake")
          )}
        >
          {pinSet && !reauthEligible && (
            <div className="min-w-0 sm:col-span-3">
              <label htmlFor="sec-cur-pin" className="mb-1 block text-xs font-medium">
                {t("security.currentPinLabel")}
              </label>
              <input
                id="sec-cur-pin"
                type="password"
                inputMode="numeric"
                value={currentPin}
                onChange={(e) =>
                  setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 8))
                }
                placeholder="••••"
                className="h-11 w-full max-w-xs rounded-xl border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
          )}

          <div className="min-w-0">
            <label htmlFor="sec-new-pin" className="mb-1 block text-xs font-medium">
              {pinSet ? t("security.newPinLabel") : t("security.setPinLabel")}
            </label>
            <input
              id="sec-new-pin"
              type="password"
              inputMode="numeric"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              placeholder="4–8 digits"
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
            />
          </div>

          <div className="min-w-0">
            <label htmlFor="sec-confirm-pin" className="mb-1 block text-xs font-medium">
              {t("security.confirmPinLabel")}
            </label>
            <input
              id="sec-confirm-pin"
              type="password"
              inputMode="numeric"
              value={confirmPin}
              onChange={(e) =>
                setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 8))
              }
              placeholder="••••"
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
            />
          </div>

          <div className="min-w-0">
            <label
              htmlFor="sec-lock-timeout"
              className="mb-1 block text-xs font-medium"
            >
              {t("security.autoLockLabel")}
            </label>
            <select
              id="sec-lock-timeout"
              value={timeoutSeconds}
              onChange={(e) =>
                void handleUpdateTimeout(
                  Number(e.target.value) as 0 | 60 | 300 | 900 | 1800
                )
              }
              className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-xs"
            >
              <option value={0}>{t("security.timeouts.0")}</option>
              <option value={60}>{t("security.timeouts.60")}</option>
              <option value={300}>{t("security.timeouts.300")}</option>
              <option value={900}>{t("security.timeouts.900")}</option>
              <option value={1800}>{t("security.timeouts.1800")}</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
            <button
              type="submit"
              disabled={busy}
              className="btn-gold-gradient min-h-11 cursor-pointer rounded-xl px-4 text-xs font-bold disabled:opacity-60"
            >
              {pinSet ? t("security.changePinButton") : t("security.enablePinButton")}
            </button>

            {pinSet && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggleLockEnabled(!appLockEnabled)}
                className="min-h-11 cursor-pointer rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-muted"
              >
                {appLockEnabled
                  ? t("security.disableLockButton")
                  : t("security.reEnableLockButton")}
              </button>
            )}
          </div>
        </form>

        {/* Biometric WebAuthn */}
        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Fingerprint className="size-4 text-primary" aria-hidden="true" />
              <span>{t("security.biometricTitle")}</span>
            </div>
            {webAuthnSupported ? (
              <button
                type="button"
                disabled={busy || !pinSet}
                onClick={() => void handleRegisterBiometric()}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50"
              >
                <span>{t("security.registerBiometricButton")}</span>
              </button>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                {t("security.biometricUnsupported")}
              </span>
            )}
          </div>

          {credentials.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("security.noBiometrics")}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {credentials.map((cred) => (
                <li
                  key={cred.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                >
                  <span className="truncate font-medium">
                    {cred.device_label || t("security.biometricDeviceLabel")}
                    {biometricEnabled ? ` · ${t("common.done")}` : ""}
                  </span>
                  <button
                    type="button"
                    aria-label={t("security.removeBiometricAria")}
                    onClick={() => void handleRemoveBiometric(cred.id)}
                    className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-expense"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {securityErr && (
          <p role="alert" className="text-xs font-medium text-expense">
            {securityErr}
          </p>
        )}
        {securityMsg && (
          <p
            role="status"
            className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
          >
            {securityMsg}
          </p>
        )}
      </section>

      {/* 2. BACKUP & RESTORE */}
      <section
        aria-label={t("security.backupTitle")}
        className={cn(
          "space-y-3",
          isPage
            ? "card-soft-surface w-full min-w-0 rounded-[18px] bg-card p-5 sm:p-6 lg:col-span-6"
            : "rounded-2xl border border-border bg-background/60 p-4"
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">{t("security.backupTitle")}</h3>
            <p className="text-xs text-muted-foreground">
              {t("security.backupSubtitle")}
            </p>
          </div>
          <HardDriveDownload className="size-4 text-primary" aria-hidden="true" />
        </div>

        {backupProgress && (
          <LazyHonestProgressBar
            title={backupProgress.title}
            steps={backupProgress.steps}
            percent={backupProgress.percent}
            compact
          />
        )}

        <div className="flex flex-wrap gap-2">
          <a
            href="/api/backup/export?format=json"
            download
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted"
          >
            <FileJson className="size-4 text-primary" aria-hidden="true" />
            <span>{t("security.downloadJsonBackup")}</span>
          </a>
          <a
            href="/api/backup/export?format=xlsx"
            download
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted"
          >
            <FileSpreadsheet className="size-4 text-primary" aria-hidden="true" />
            <span>{t("security.downloadExcelBackup")}</span>
          </a>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveCloudSnapshot()}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted disabled:opacity-60"
          >
            <CloudUpload className="size-4 text-primary" aria-hidden="true" />
            <span>{t("security.saveCloudBackupButton")}</span>
          </button>
        </div>

        <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-xs font-medium">
          <input
            type="checkbox"
            checked={weeklyBackupEnabled}
            onChange={(e) => void handleToggleWeeklyBackup(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span>{t("security.weeklyBackupToggle")}</span>
        </label>

        {cloudBackups.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("security.noCloudBackups")}
          </p>
        ) : (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold">{t("security.recentCloudBackups")}</p>
            <ul className="space-y-1.5">
              {cloudBackups.map((b) => (
                <li
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                >
                  <span className="truncate font-mono">{b.file_name}</span>
                  <button
                    type="button"
                    onClick={() => void handleDownloadCloudBackup(b.id)}
                    className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium hover:bg-muted"
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    <span>{t("security.downloadCloudButton")}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Restore from file */}
        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold">{t("security.restoreTitle")}</p>
              <p className="text-[11px] text-muted-foreground">
                {t("security.restoreSubtitle")}
              </p>
            </div>
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold hover:bg-muted">
              <Upload className="size-3.5 text-primary" aria-hidden="true" />
              <span>{t("security.chooseBackupFileButton")}</span>
              <input
                type="file"
                accept=".json,.xlsx,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => void handleRestoreFileChosen(e)}
                className="sr-only"
              />
            </label>
          </div>

          {restoreErr && (
            <p role="alert" className="text-xs font-medium text-expense">
              {restoreErr}
            </p>
          )}
          {restoreMsg && (
            <p
              role="status"
              className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
            >
              {restoreMsg}
            </p>
          )}

          {restorePreview && (
            <div className="space-y-2 rounded-xl border border-border bg-card p-3 text-xs">
              <p className="font-semibold">{t("security.restorePreviewTitle")}</p>
              <p className="text-muted-foreground">
                {t("security.restorePreviewSummary", {
                  tx: restorePreview.transactionsToAddCount,
                  dup: restorePreview.transactionsDuplicatesCount,
                  cats: restorePreview.categoriesToAddCount,
                  goals: restorePreview.goalsToAddCount,
                  budgets: restorePreview.budgetsToAddCount,
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCommitRestore()}
                  className="btn-brand-primary inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                >
                  {busy && (
                    <LoaderCircle
                      className="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  <span>{t("security.commitRestoreButton")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRestorePayload(null);
                    setRestorePreview(null);
                  }}
                  className="min-h-10 cursor-pointer rounded-xl border border-border px-3 text-xs font-medium"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. PRIVACY CONTROLS & DELETE ALL DATA */}
      <section
        aria-label={t("security.privacyTitle")}
        className={cn(
          "space-y-3",
          isPage
            ? "card-soft-surface w-full min-w-0 rounded-[18px] border-destructive/30 bg-card p-5 sm:p-6 lg:col-span-12"
            : "rounded-2xl border border-destructive/30 bg-expense-muted/20 p-4"
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">{t("security.privacyTitle")}</h3>
            <p className="text-xs text-muted-foreground">
              {t("security.noSuperAdminNote")}
            </p>
          </div>
          <Link
            href="/privacy"
            className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            <span>{t("common.privacyPolicy")}</span>
          </Link>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href="/api/backup/export?format=json"
            download
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold hover:bg-muted"
          >
            <FileJson className="size-3.5 text-primary" aria-hidden="true" />
            <span>{t("security.exportAllJson")}</span>
          </a>
          <a
            href="/api/backup/export?format=xlsx"
            download
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold hover:bg-muted"
          >
            <FileSpreadsheet className="size-3.5 text-primary" aria-hidden="true" />
            <span>{t("security.exportAllExcel")}</span>
          </a>
        </div>

        <form onSubmit={handleDeleteAllMyData} className="space-y-2.5">
          <label
            htmlFor="delete-all-confirm"
            className="block text-xs font-medium text-foreground"
          >
            {t("security.deleteAllLabel")}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="delete-all-confirm"
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="DELETE"
              className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 font-mono text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="min-h-11 cursor-pointer rounded-xl bg-destructive px-4 text-xs font-bold text-destructive-foreground hover:opacity-90 disabled:opacity-60"
            >
              {t("security.deleteAllButton")}
            </button>
          </div>

          {deleteErr && (
            <p role="alert" className="text-xs font-medium text-expense">
              {deleteErr}
            </p>
          )}
          {deleteDone && (
            <p role="status" className="text-xs font-semibold text-income">
              {t("security.deleteAllDoneToast")}
            </p>
          )}
        </form>
      </section>
    </WrapperTag>
  );
}
