"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  KeyRound,
  Laptop,
  LoaderCircle,
  Lock,
  LogOut,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { prepareAvatarFileForUpload } from "@/lib/account/avatar";
import type { UserPlan } from "@/lib/account/plan";
import { formatDateInTimezone } from "@/lib/datetime/timezone";
import { deriveDisplayNameAndInitials } from "@/lib/format/user-display";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import { useAccountStatus } from "@/components/account/account-status-context";
import { LazyHonestProgressBar } from "@/components/motion/lazy-celebration";
import type { ProgressStepItem } from "@/components/motion/honest-progress";
import {
  describeUserAgent,
  getCurrentPushEndpointHash,
  type PushDeviceSummary,
} from "@/lib/push/client-subscribe";
import type { LocalSettings } from "@/lib/offline/db";

export interface AccountClientProps {
  userId: string;
  userEmail: string | null;
  pendingNewEmail: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  plan: UserPlan;
  deletionRequestedAt: string | null;
  deletionScheduledFor: string | null;
  reauthSatisfied: boolean;
  reauthMethod: "password" | "magiclink" | null;
  initialSettings: LocalSettings | null;
  initialReauthBanner?: boolean;
  initialEmailStepNotice?: boolean;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AccountClient({
  userId,
  userEmail,
  pendingNewEmail: initialPendingEmail,
  displayName: initialDisplayName,
  avatarUrl: initialAvatarUrl,
  plan,
  deletionRequestedAt: initialDeletionReqAt,
  deletionScheduledFor: initialDeletionSchedFor,
  reauthSatisfied: initialReauthSatisfied,
  reauthMethod: initialReauthMethod,
  initialSettings,
  initialReauthBanner = false,
  initialEmailStepNotice = false,
}: AccountClientProps) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const accountStatus = useAccountStatus();
  const timezone = initialSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";

  // Profile & avatar state
  const [currentEmail, setCurrentEmail] = React.useState<string | null>(userEmail);
  const [nameInput, setNameInput] = React.useState(initialDisplayName ?? "");
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(initialAvatarUrl);
  const [profileBusy, setProfileBusy] = React.useState(false);
  const [profileStatus, setProfileStatus] = React.useState<string | null>(null);
  const [profileError, setProfileError] = React.useState<string | null>(null);

  // Reauth state
  const [reauthSatisfied, setReauthSatisfied] = React.useState(initialReauthSatisfied);
  const [reauthMethod, setReauthMethod] = React.useState<
    "password" | "magiclink" | null
  >(initialReauthMethod);
  const [reauthPassword, setReauthPassword] = React.useState("");
  const [showReauthPw, setShowReauthPw] = React.useState(false);
  const [reauthOtpSent, setReauthOtpSent] = React.useState(false);
  const [reauthOtpCode, setReauthOtpCode] = React.useState("");
  const [reauthBusy, setReauthBusy] = React.useState(false);
  const [reauthNotice, setReauthNotice] = React.useState<string | null>(
    initialReauthBanner ? t("account.reauthVerifiedNotice") : null
  );
  const [reauthError, setReauthError] = React.useState<string | null>(null);

  // Email change state
  const [newEmail, setNewEmail] = React.useState("");
  const [pendingNewEmail, setPendingNewEmail] = React.useState<string | null>(
    initialPendingEmail
  );
  const [emailBusy, setEmailBusy] = React.useState(false);
  const [emailStatus, setEmailStatus] = React.useState<string | null>(
    initialEmailStepNotice ? t("account.emailStep1Notice") : null
  );
  const [emailError, setEmailError] = React.useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showCurrentPw, setShowCurrentPw] = React.useState(false);
  const [showNewPw, setShowNewPw] = React.useState(false);
  const [showConfirmPw, setShowConfirmPw] = React.useState(false);
  const [passwordBusy, setPasswordBusy] = React.useState(false);
  const [passwordStatus, setPasswordStatus] = React.useState<string | null>(null);
  const [passwordError, setPasswordError] = React.useState<string | null>(null);

  // Devices & session state
  const [devices, setDevices] = React.useState<PushDeviceSummary[]>([]);
  const [devicesLoading, setDevicesLoading] = React.useState(true);
  const [currentEndpointHash, setCurrentEndpointHash] = React.useState<string | null>(
    null
  );
  const [removingDeviceId, setRemovingDeviceId] = React.useState<string | null>(null);
  const [deviceNotice, setDeviceNotice] = React.useState<string | null>(null);
  const [lastSignInAt, setLastSignInAt] = React.useState<string | null>(null);
  const [signOutAllBusy, setSignOutAllBusy] = React.useState(false);
  const [signOutAllError, setSignOutAllError] = React.useState<string | null>(null);
  const signOutDialogRef = React.useRef<HTMLDialogElement | null>(null);

  // Export & deletion state
  const [exportingFormat, setExportingFormat] = React.useState<"json" | "xlsx" | null>(
    null
  );
  const [exportProgress, setExportProgress] = React.useState<{
    title: string;
    percent: number;
    steps: ProgressStepItem[];
  } | null>(null);
  const [exportStatus, setExportStatus] = React.useState<string | null>(null);
  const [exportError, setExportError] = React.useState<string | null>(null);

  const [deletionReqAt, setDeletionReqAt] = React.useState<string | null>(
    initialDeletionReqAt
  );
  const [deletionSchedFor, setDeletionSchedFor] = React.useState<string | null>(
    initialDeletionSchedFor
  );
  const [deleteConfirmText, setDeleteConfirmText] = React.useState("");
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [deleteStatus, setDeleteStatus] = React.useState<string | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [householdOwnerBlocked, setHouseholdOwnerBlocked] = React.useState(false);
  const deleteDialogRef = React.useRef<HTMLDialogElement | null>(null);

  React.useEffect(() => {
    document.title = `${t("account.pageTitle")} | ${APP_CONFIG.name}`;
  }, [t]);

  React.useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/push/subscriptions", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("/api/account/profile", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      getCurrentPushEndpointHash(),
    ]).then(([pushData, profData, localHash]) => {
      if (!active) return;
      if (pushData && Array.isArray(pushData.devices)) {
        setDevices(pushData.devices as PushDeviceSummary[]);
      }
      if (profData?.currentSession?.last_sign_in_at) {
        setLastSignInAt(String(profData.currentSession.last_sign_in_at));
      }
      if (profData?.reauth) {
        setReauthSatisfied(Boolean(profData.reauth.ok));
        setReauthMethod(profData.reauth.method ?? null);
      }
      if (profData?.profile) {
        if (typeof profData.profile.email === "string") {
          setCurrentEmail(profData.profile.email);
        }
        if (typeof profData.profile.avatar_url !== "undefined") {
          setAvatarUrl(profData.profile.avatar_url ?? null);
          accountStatus.updateAccountStatus({
            avatarUrl: profData.profile.avatar_url ?? null,
          });
        }
        setPendingNewEmail(profData.profile.pending_new_email ?? null);
        setDeletionReqAt(profData.profile.deletion_requested_at ?? null);
        setDeletionSchedFor(profData.profile.deletion_scheduled_for ?? null);
      }
      setCurrentEndpointHash(localHash);
      setDevicesLoading(false);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { initials } = deriveDisplayNameAndInitials(nameInput, currentEmail);
  const clientUserAgent = typeof navigator !== "undefined" ? navigator.userAgent : null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileStatus(null);
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setProfileError(t("account.invalidDisplayName"));
      return;
    }
    setProfileBusy(true);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: trimmed }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setProfileError(
          body.error?.startsWith("account.")
            ? t(body.error)
            : t("account.profileSaveError")
        );
        return;
      }
      accountStatus.updateAccountStatus({ displayName: trimmed });
      setProfileStatus(t("account.profileSaved"));
    } catch {
      setProfileError(t("account.profileSaveError"));
    } finally {
      setProfileBusy(false);
    }
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setProfileError(null);
    setProfileStatus(null);

    const prepared = await prepareAvatarFileForUpload(file);
    if (!prepared.ok) {
      setProfileError(
        prepared.code === "too_large"
          ? t("account.avatarTooLarge")
          : t("account.avatarInvalidType")
      );
      return;
    }

    setProfileBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", prepared.file);
      const res = await fetch("/api/account/avatar", {
        method: "POST",
        body: fd,
      });
      const body = (await res.json().catch(() => ({}))) as {
        avatar_url?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setProfileError(
          body.error === "too_large"
            ? t("account.avatarTooLarge")
            : body.error === "invalid_type"
              ? t("account.avatarInvalidType")
              : t("account.avatarUploadError")
        );
        return;
      }
      const nextUrl = body.avatar_url ?? null;
      setAvatarUrl(nextUrl);
      accountStatus.updateAccountStatus({ avatarUrl: nextUrl });
      setProfileStatus(t("account.avatarSaved"));
    } catch {
      setProfileError(t("account.avatarUploadError"));
    } finally {
      setProfileBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setProfileError(null);
    setProfileStatus(null);
    setProfileBusy(true);
    try {
      const res = await fetch("/api/account/avatar", { method: "DELETE" });
      if (!res.ok) {
        setProfileError(t("account.avatarRemoveError"));
        return;
      }
      setAvatarUrl(null);
      accountStatus.updateAccountStatus({ avatarUrl: null });
      setProfileStatus(t("account.avatarRemoved"));
    } catch {
      setProfileError(t("account.avatarRemoveError"));
    } finally {
      setProfileBusy(false);
    }
  };

  const handleReauthWithPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setReauthError(null);
    setReauthNotice(null);
    if (!reauthPassword) {
      setReauthError(t("account.reauthInvalidPassword"));
      return;
    }
    setReauthBusy(true);
    try {
      const res = await fetch("/api/account/reauth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "password", password: reauthPassword }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setReauthError(
          res.status === 429 || body.error === "rate_limited"
            ? t("auth.errors.rateLimited")
            : body.error === "invalid_credentials"
              ? t("account.reauthInvalidPassword")
              : t("account.reauthFailed")
        );
        return;
      }
      setReauthPassword("");
      setReauthOtpSent(false);
      setReauthOtpCode("");
      setReauthSatisfied(true);
      setReauthMethod("password");
      setReauthNotice(t("account.reauthVerifiedNotice"));
    } catch {
      setReauthError(t("account.reauthFailed"));
    } finally {
      setReauthBusy(false);
    }
  };

  const handleSendReauthMagicLink = async () => {
    setReauthError(null);
    setReauthNotice(null);
    setReauthBusy(true);
    try {
      const res = await fetch("/api/account/reauth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "magiclink" }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setReauthError(
          res.status === 429 || body.error === "rate_limited"
            ? t("auth.errors.rateLimited")
            : t("account.reauthFailed")
        );
        return;
      }
      setReauthOtpSent(true);
      setReauthNotice(t("account.reauthMagicLinkSent"));
    } catch {
      setReauthError(t("account.reauthFailed"));
    } finally {
      setReauthBusy(false);
    }
  };

  const handleVerifyReauthOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setReauthError(null);
    setReauthNotice(null);
    const code = reauthOtpCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setReauthError(t("auth.errors.invalidCode"));
      return;
    }
    setReauthBusy(true);
    try {
      const res = await fetch("/api/account/reauth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "otp", code }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setReauthError(
          res.status === 429 || body.error === "rate_limited"
            ? t("auth.errors.rateLimited")
            : body.error?.includes(".")
              ? t(body.error)
              : t("auth.errors.invalidCode")
        );
        return;
      }
      setReauthOtpSent(false);
      setReauthOtpCode("");
      setReauthSatisfied(true);
      setReauthMethod("magiclink");
      setReauthNotice(t("account.reauthVerifiedNotice"));
    } catch {
      setReauthError(t("account.reauthFailed"));
    } finally {
      setReauthBusy(false);
    }
  };

  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setEmailStatus(null);
    if (!newEmail.trim()) {
      setEmailError(t("auth.errors.invalidEmail"));
      return;
    }
    setEmailBusy(true);
    try {
      const res = await fetch("/api/account/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newEmail: newEmail.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        pending_new_email?: string;
        error?: string;
      };
      if (!res.ok) {
        if (body.error === "reauth_required") {
          setReauthSatisfied(false);
          setEmailError(t("account.reauthRequiredError"));
        } else if (res.status === 429 || body.error === "rate_limited") {
          setEmailError(t("auth.errors.rateLimited"));
        } else if (body.error?.includes(".")) {
          setEmailError(t(body.error));
        } else {
          setEmailError(t("account.emailChangeFailed"));
        }
        return;
      }
      setPendingNewEmail(body.pending_new_email ?? newEmail.trim().toLowerCase());
      setNewEmail("");
      setEmailStatus(t("account.emailConfirmationSent"));
    } catch {
      setEmailError(t("account.emailChangeFailed"));
    } finally {
      setEmailBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordStatus(null);

    if (newPassword !== confirmPassword) {
      setPasswordError(t("auth.errors.passwordMismatch"));
      return;
    }
    if (
      newPassword.length < 8 ||
      !/[A-Za-z]/.test(newPassword) ||
      !/\d/.test(newPassword)
    ) {
      setPasswordError(t("account.passwordNeedsLetterAndDigit"));
      return;
    }

    setPasswordBusy(true);
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        if (body.error === "reauth_required") {
          setReauthSatisfied(false);
          setPasswordError(t("account.reauthRequiredError"));
        } else if (res.status === 429 || body.error === "rate_limited") {
          setPasswordError(t("auth.errors.rateLimited"));
        } else if (body.error === "invalid_credentials") {
          setPasswordError(t("account.reauthInvalidPassword"));
        } else if (body.error?.includes(".")) {
          setPasswordError(t(body.error));
        } else {
          setPasswordError(t("account.passwordChangeFailed"));
        }
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordStatus(t("account.passwordChangedSuccess"));
    } catch {
      setPasswordError(t("account.passwordChangeFailed"));
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleRemoveDevice = async (id: string) => {
    setRemovingDeviceId(id);
    setDeviceNotice(null);
    try {
      const res = await fetch(`/api/push/subscriptions/${id}`, { method: "DELETE" });
      if (res.ok) {
        setDevices((prev) => prev.filter((d) => d.id !== id));
        setDeviceNotice(t("push.deviceRemoved"));
      }
    } catch {
      // Ignore network hiccup calmly
    } finally {
      setRemovingDeviceId(null);
    }
  };

  const handleConfirmSignOutAll = async () => {
    setSignOutAllError(null);
    setSignOutAllBusy(true);
    try {
      const res = await fetch("/api/account/sign-out-all", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      signOutDialogRef.current?.close();
      if (!res.ok) {
        if (body.error === "reauth_required") {
          setReauthSatisfied(false);
          setSignOutAllError(t("account.reauthRequiredError"));
        } else {
          setSignOutAllError(t("account.signOutAllError"));
        }
        return;
      }
      router.push("/login");
      router.refresh();
    } catch {
      signOutDialogRef.current?.close();
      setSignOutAllError(t("account.signOutAllError"));
    } finally {
      setSignOutAllBusy(false);
    }
  };

  const handleFullExport = async (format: "json" | "xlsx") => {
    setExportError(null);
    setExportStatus(null);
    setExportingFormat(format);
    setExportProgress({
      title: t("account.exportProgressTitle"),
      percent: 25,
      steps: [
        { id: "read", label: t("motion.stepReadingData"), status: "active" },
        { id: "collect", label: t("account.exportStepCollect"), status: "pending" },
        { id: "build", label: t("account.exportStepBuild"), status: "pending" },
      ],
    });
    try {
      const res = await fetch(`/api/account/export?format=${format}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setExportError(
          res.status === 429 ? t("auth.errors.rateLimited") : t("export.failedToast")
        );
        setExportProgress(null);
        return;
      }
      setExportProgress({
        title: t("account.exportProgressTitle"),
        percent: 70,
        steps: [
          { id: "read", label: t("motion.stepReadingData"), status: "done" },
          { id: "collect", label: t("account.exportStepCollect"), status: "done" },
          { id: "build", label: t("account.exportStepBuild"), status: "active" },
        ],
      });
      const blob = await res.blob();
      const dateTag = new Date().toISOString().slice(0, 10);
      triggerDownload(blob, `moneymate-account-export-${dateTag}.${format}`);
      setExportProgress({
        title: t("account.exportProgressTitle"),
        percent: 100,
        steps: [
          { id: "read", label: t("motion.stepReadingData"), status: "done" },
          { id: "collect", label: t("account.exportStepCollect"), status: "done" },
          { id: "build", label: t("account.exportStepBuild"), status: "done" },
        ],
      });
      setExportStatus(
        t(format === "xlsx" ? "account.exportExcelReady" : "account.exportJsonReady")
      );
    } catch {
      setExportError(t("export.failedToast"));
      setExportProgress(null);
    } finally {
      setExportingFormat(null);
    }
  };

  const handleOpenDeleteDialog = (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    setDeleteStatus(null);
    setHouseholdOwnerBlocked(false);
    if (deleteConfirmText.trim() !== "DELETE ACCOUNT") {
      setDeleteError(t("account.deleteConfirmationMismatch"));
      return;
    }
    deleteDialogRef.current?.showModal();
  };

  const handleConfirmAccountDeletion = async () => {
    setDeleteBusy(true);
    setDeleteError(null);
    setHouseholdOwnerBlocked(false);
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: deleteConfirmText.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        deletion_requested_at?: string;
        deletion_scheduled_for?: string;
      };
      deleteDialogRef.current?.close();
      if (!res.ok) {
        if (body.error === "household_owner_transfer_required") {
          setHouseholdOwnerBlocked(true);
          setDeleteError(t("account.householdOwnerBlockError"));
        } else if (body.error === "app_lock_required") {
          setDeleteError(t("account.appLockRequiredError"));
        } else if (body.error === "reauth_required") {
          setReauthSatisfied(false);
          setDeleteError(t("account.reauthRequiredError"));
        } else if (res.status === 429 || body.error === "rate_limited") {
          setDeleteError(t("auth.errors.rateLimited"));
        } else if (body.error?.includes(".")) {
          setDeleteError(t(body.error));
        } else {
          setDeleteError(t("account.deleteRequestError"));
        }
        return;
      }
      const nextReq = body.deletion_requested_at ?? new Date().toISOString();
      const nextSched =
        body.deletion_scheduled_for ??
        new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      setDeletionReqAt(nextReq);
      setDeletionSchedFor(nextSched);
      setDeleteConfirmText("");
      accountStatus.updateAccountStatus({ deletionScheduledFor: nextSched });
      setDeleteStatus(
        t("account.deletionScheduledNotice", { date: nextSched.slice(0, 10) })
      );
    } catch {
      deleteDialogRef.current?.close();
      setDeleteError(t("account.deleteRequestError"));
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleCancelDeletion = async () => {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const res = await fetch("/api/account/delete", { method: "DELETE" });
      if (!res.ok) {
        setDeleteError(t("account.cancelDeletionError"));
        return;
      }
      setDeletionReqAt(null);
      setDeletionSchedFor(null);
      accountStatus.updateAccountStatus({ deletionScheduledFor: null });
      setDeleteStatus(t("account.deletionCancelledNotice"));
    } catch {
      setDeleteError(t("account.cancelDeletionError"));
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <AppShell
      userId={userId}
      userEmail={currentEmail}
      displayName={nameInput || initialDisplayName}
      timezone={timezone}
      serverPalette={initialSettings?.palette ?? null}
      wideLayout
    >
      <div data-testid="account-page-root" className="w-full min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {t("account.title")}
            </h1>
            <p className="mt-0.5 break-words text-sm text-muted-foreground">
              {t("account.subtitle")}
            </p>
          </div>
          <Link
            href="/security"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            <span>{t("nav.security")}</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* 1. Profile & Avatar */}
          <section
            aria-label={t("account.profileCardTitle")}
            className="card-soft-surface w-full min-w-0 space-y-4 rounded-[18px] bg-card p-5 sm:p-6 lg:col-span-7"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  {t("account.profileCardTitle")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t("account.profileCardSubtitle")}
                </p>
              </div>
              <User className="size-4 shrink-0 text-primary" aria-hidden="true" />
            </div>

            <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-background/60 p-4">
              <div
                data-testid="account-avatar-preview"
                className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-lg font-bold text-primary-foreground"
              >
                {avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={avatarUrl}
                    alt={t("account.avatarAlt")}
                    width={64}
                    height={64}
                    className="size-16 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  initials
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("account.avatarRules")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted">
                    <Upload className="size-3.5 text-primary" aria-hidden="true" />
                    <span>{t("account.uploadAvatarButton")}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleAvatarSelected(e)}
                      data-testid="account-avatar-input"
                      className="sr-only"
                    />
                  </label>
                  {avatarUrl && (
                    <button
                      type="button"
                      disabled={profileBusy}
                      onClick={() => void handleRemoveAvatar()}
                      data-testid="account-remove-avatar-btn"
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border px-3.5 text-xs font-medium text-expense hover:bg-expense-muted disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      <span>{t("account.removeAvatarButton")}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3">
              {currentEmail && (
                <p
                  data-testid="account-profile-email"
                  className="text-xs font-medium text-muted-foreground"
                >
                  {t("account.signedInEmailLabel")}:{" "}
                  <span className="font-semibold text-foreground">{currentEmail}</span>
                </p>
              )}
              <div className="space-y-1.5">
                <label
                  htmlFor="account-display-name"
                  className="block text-xs font-medium text-foreground"
                >
                  {t("account.displayNameLabel")}
                </label>
                <input
                  id="account-display-name"
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  maxLength={80}
                  autoComplete="name"
                  required
                  className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={profileBusy}
                  data-testid="account-save-profile-btn"
                  className="btn-gold-gradient inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                >
                  {profileBusy && (
                    <LoaderCircle
                      className="size-3.5 motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  <span>{t("account.saveProfileButton")}</span>
                </button>
              </div>
            </form>

            {profileError && (
              <p role="alert" className="text-xs font-medium text-expense">
                {profileError}
              </p>
            )}
            {profileStatus && (
              <p
                role="status"
                className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
              >
                {profileStatus}
              </p>
            )}
          </section>

          {/* 2. Plan Card */}
          <section
            aria-label={t("account.planCardTitle")}
            data-testid="account-plan-card"
            className="card-soft-surface flex w-full min-w-0 flex-col justify-between gap-4 rounded-[18px] bg-card p-5 sm:p-6 lg:col-span-5"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    {t("account.planCardTitle")}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {t("account.planCardSubtitle")}
                  </p>
                </div>
                <Sparkles className="size-4 shrink-0 text-primary" aria-hidden="true" />
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-background/60 p-4">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("account.currentPlanLabel")}:
                </span>
                <span
                  data-testid="account-plan-badge"
                  className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-bold text-accent-foreground"
                >
                  {t(`account.plans.${plan}`)}
                </span>
              </div>

              <p className="text-xs leading-relaxed text-muted-foreground">
                {plan === "premium"
                  ? t("account.planPremiumDesc")
                  : t("account.planFreeDesc")}
              </p>
            </div>

            <Link
              href="/settings#notifications"
              className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <span>{t("account.viewReportSettingLink")}</span>
            </Link>
          </section>

          {/* 3. Re-auth, Email & Password */}
          <section
            aria-label={t("account.credentialsTitle")}
            className="card-soft-surface w-full min-w-0 space-y-5 rounded-[18px] bg-card p-5 sm:p-6 lg:col-span-7"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  {t("account.credentialsTitle")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t("account.credentialsSubtitle")}
                </p>
              </div>
              <span
                data-testid="account-reauth-badge"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs font-semibold text-foreground"
              >
                {reauthSatisfied ? (
                  <CheckCircle2 className="size-3.5 text-income" aria-hidden="true" />
                ) : (
                  <KeyRound className="size-3.5 text-warning" aria-hidden="true" />
                )}
                <span>
                  {reauthSatisfied
                    ? t("account.reauthStatusVerified")
                    : t("account.reauthStatusNeeded")}
                </span>
              </span>
            </div>

            {/* Recent re-authentication block */}
            <div className="space-y-3 rounded-2xl border border-border bg-background/60 p-4">
              <p className="text-xs font-semibold text-foreground">
                {t("account.reauthTitle")}
              </p>
              <p className="text-xs text-muted-foreground">{t("account.reauthDesc")}</p>
              <form onSubmit={handleReauthWithPassword} className="space-y-2.5">
                <input
                  type="email"
                  name="username"
                  value={currentEmail ?? ""}
                  readOnly
                  tabIndex={-1}
                  aria-hidden="true"
                  autoComplete="username"
                  className="sr-only"
                />
                <label
                  htmlFor="reauth-password"
                  className="block text-xs font-medium text-foreground"
                >
                  {t("account.reauthEmailForLabel", { email: currentEmail ?? "-" })}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex min-w-0 flex-1 items-center">
                    <input
                      id="reauth-password"
                      name="reauth-password"
                      type={showReauthPw ? "text" : "password"}
                      value={reauthPassword}
                      onChange={(e) => setReauthPassword(e.target.value)}
                      placeholder={t("account.currentPasswordPlaceholder")}
                      autoComplete="current-password"
                      className="h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3 pr-11 text-sm"
                    />
                    <button
                      type="button"
                      data-testid="toggle-reauth-pw-btn"
                      aria-pressed={showReauthPw}
                      aria-label={t("account.togglePasswordVisibility")}
                      onClick={() => setShowReauthPw((v) => !v)}
                      className="absolute right-1 flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {showReauthPw ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={reauthBusy}
                    data-testid="reauth-password-btn"
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted disabled:opacity-60"
                  >
                    <span>{t("account.reauthPasswordButton")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={reauthBusy}
                    onClick={() => void handleSendReauthMagicLink()}
                    data-testid="reauth-magiclink-btn"
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted disabled:opacity-60"
                  >
                    <Mail className="size-3.5 text-primary" aria-hidden="true" />
                    <span>{t("account.reauthMagicLinkButton")}</span>
                  </button>
                </div>
              </form>
              {reauthOtpSent && (
                <form
                  onSubmit={handleVerifyReauthOtp}
                  data-testid="reauth-otp-form"
                  className="flex flex-wrap items-center gap-2 pt-1"
                >
                  <label htmlFor="reauth-otp-code" className="sr-only">
                    {t("account.reauthOtpPlaceholder")}
                  </label>
                  <input
                    id="reauth-otp-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    autoComplete="one-time-code"
                    value={reauthOtpCode}
                    onChange={(e) => setReauthOtpCode(e.target.value)}
                    placeholder={t("account.reauthOtpPlaceholder")}
                    className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-card px-3 font-mono text-sm"
                  />
                  <button
                    type="submit"
                    disabled={reauthBusy}
                    data-testid="reauth-verify-otp-btn"
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted disabled:opacity-60"
                  >
                    <span>{t("account.reauthVerifyCodeButton")}</span>
                  </button>
                </form>
              )}
              {reauthError && (
                <p role="alert" className="text-xs font-medium text-expense">
                  {reauthError}
                </p>
              )}
              {reauthNotice && (
                <p
                  role="status"
                  className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
                >
                  {reauthNotice}
                </p>
              )}
            </div>

            {/* Change email */}
            <form
              onSubmit={handleChangeEmail}
              className="space-y-3 border-t border-border pt-4"
            >
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-foreground">
                  {t("account.changeEmailTitle")}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {t("account.currentEmailNote", { email: currentEmail ?? "-" })}
                </p>
              </div>

              {pendingNewEmail && (
                <div
                  role="status"
                  data-testid="pending-email-banner"
                  className="flex items-start gap-2 rounded-xl border border-warning/35 bg-warning-muted p-3 text-xs text-warning"
                >
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {t("account.pendingEmailNotice", { email: pendingNewEmail })}
                  </span>
                </div>
              )}

              <div className="space-y-1">
                <label
                  htmlFor="account-new-email"
                  className="block text-xs font-medium text-foreground"
                >
                  {t("account.newEmailLabel")}
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="account-new-email"
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    autoComplete="email"
                    spellCheck={false}
                    required
                    className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={emailBusy}
                    data-testid="change-email-submit-btn"
                    className="btn-brand-primary inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                  >
                    <span>{t("account.changeEmailButton")}</span>
                  </button>
                </div>
              </div>
              {emailError && (
                <p role="alert" className="text-xs font-medium text-expense">
                  {emailError}
                </p>
              )}
              {emailStatus && (
                <p
                  role="status"
                  className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
                >
                  {emailStatus}
                </p>
              )}
            </form>

            {/* Change password */}
            <form
              onSubmit={handleChangePassword}
              className="space-y-3 border-t border-border pt-4"
            >
              <input
                type="email"
                name="username"
                value={currentEmail ?? ""}
                readOnly
                tabIndex={-1}
                aria-hidden="true"
                autoComplete="username"
                className="sr-only"
              />
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("account.changePasswordTitle")}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {reauthMethod === "magiclink"
                    ? t("account.changePasswordMagicLinkHint")
                    : t("account.changePasswordHint")}
                </p>
              </div>

              {reauthMethod !== "magiclink" && (
                <div className="space-y-1">
                  <label
                    htmlFor="account-current-password"
                    className="block text-xs font-medium text-foreground"
                  >
                    {t("account.currentPasswordLabel")}
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="account-current-password"
                      type={showCurrentPw ? "text" : "password"}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      autoComplete="current-password"
                      className="h-11 w-full rounded-xl border border-input bg-background px-3 pr-11 text-sm"
                    />
                    <button
                      type="button"
                      aria-pressed={showCurrentPw}
                      aria-label={t("account.togglePasswordVisibility")}
                      onClick={() => setShowCurrentPw((v) => !v)}
                      className="absolute right-1 flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
                    >
                      {showCurrentPw ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label
                  htmlFor="account-new-password"
                  className="block text-xs font-medium text-foreground"
                >
                  {t("account.newPasswordLabel")}
                </label>
                <p id="account-pw-rules" className="text-[11px] text-muted-foreground">
                  {t("account.passwordRulesHint")}
                </p>
                <div className="relative flex items-center">
                  <input
                    id="account-new-password"
                    type={showNewPw ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    aria-describedby="account-pw-rules"
                    required
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 pr-11 text-sm"
                  />
                  <button
                    type="button"
                    aria-pressed={showNewPw}
                    aria-label={t("account.togglePasswordVisibility")}
                    onClick={() => setShowNewPw((v) => !v)}
                    className="absolute right-1 flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
                  >
                    {showNewPw ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="account-confirm-password"
                  className="block text-xs font-medium text-foreground"
                >
                  {t("auth.confirmPasswordLabel")}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="account-confirm-password"
                    type={showConfirmPw ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 pr-11 text-sm"
                  />
                  <button
                    type="button"
                    data-testid="toggle-confirm-pw-btn"
                    aria-pressed={showConfirmPw}
                    aria-label={t("account.togglePasswordVisibility")}
                    onClick={() => setShowConfirmPw((v) => !v)}
                    className="absolute right-1 flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showConfirmPw ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={passwordBusy}
                data-testid="change-password-submit-btn"
                className="btn-brand-primary inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
              >
                <span>{t("account.changePasswordButton")}</span>
              </button>

              {passwordError && (
                <p role="alert" className="text-xs font-medium text-expense">
                  {passwordError}
                </p>
              )}
              {passwordStatus && (
                <p
                  role="status"
                  className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
                >
                  {passwordStatus}
                </p>
              )}
            </form>
          </section>

          {/* 4. Devices & Active Sessions */}
          <section
            aria-label={t("account.devicesCardTitle")}
            className="card-soft-surface w-full min-w-0 space-y-4 rounded-[18px] bg-card p-5 sm:p-6 lg:col-span-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  {t("account.devicesCardTitle")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t("account.devicesCardSubtitle")}
                </p>
              </div>
              <Smartphone className="size-4 shrink-0 text-primary" aria-hidden="true" />
            </div>

            {devicesLoading ? (
              <p className="text-xs text-muted-foreground">{t("common.loading")}</p>
            ) : devices.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("push.devicesEmpty")}</p>
            ) : (
              <ul className="space-y-2" data-testid="account-push-devices-list">
                {devices.map((device) => {
                  const isCurrent = Boolean(
                    currentEndpointHash &&
                    device.endpoint_hash &&
                    device.endpoint_hash === currentEndpointHash
                  );
                  return (
                    <li
                      key={device.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {describeUserAgent(device.user_agent)}
                          </span>
                          {isCurrent && (
                            <span
                              data-testid="account-this-device-badge"
                              className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground"
                            >
                              {t("account.thisDeviceBadge")}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {t("push.lastSeenLabel", {
                            date: formatDateInTimezone(
                              device.last_seen_at,
                              timezone,
                              bcp47
                            ),
                          })}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={removingDeviceId === device.id}
                        onClick={() => void handleRemoveDevice(device.id)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-xl border border-border bg-card px-3 text-xs font-medium text-expense hover:bg-expense-muted disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        <span>{t("push.removeDevice")}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {deviceNotice && (
              <p role="status" className="text-xs font-medium text-income">
                {deviceNotice}
              </p>
            )}

            {/* Honest active sessions card */}
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-center gap-2">
                <Laptop className="size-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-foreground">
                  {t("account.sessionsTitle")}
                </h3>
              </div>

              <div className="rounded-2xl border border-border bg-background/60 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-semibold text-foreground">
                    {describeUserAgent(clientUserAgent)}
                  </span>
                  <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                    {t("account.thisDeviceBadge")}
                  </span>
                </div>
                {lastSignInAt && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {t("account.lastSignInLabel", {
                      date: formatDateInTimezone(lastSignInAt, timezone, bcp47),
                    })}
                  </p>
                )}
              </div>

              <p
                data-testid="honest-sessions-note"
                className="text-xs leading-relaxed text-muted-foreground"
              >
                {t("account.sessionsHonestNote")}
              </p>

              <button
                type="button"
                disabled={signOutAllBusy}
                onClick={() => signOutDialogRef.current?.showModal()}
                data-testid="sign-out-all-btn"
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-expense hover:bg-expense-muted disabled:opacity-60"
              >
                <LogOut className="size-4" aria-hidden="true" />
                <span>{t("account.signOutAllButton")}</span>
              </button>

              {signOutAllError && (
                <p role="alert" className="text-xs font-medium text-expense">
                  {signOutAllError}
                </p>
              )}
            </div>
          </section>

          {/* 5. Full Data Export & 7-Day Account Deletion */}
          <section
            id="deletion"
            aria-label={t("account.dataControlTitle")}
            className="card-soft-surface w-full min-w-0 space-y-5 rounded-[18px] bg-card p-5 sm:p-6 lg:col-span-12"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  {t("account.dataControlTitle")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t("account.dataControlSubtitle")}
                </p>
              </div>
              <Download className="size-4 shrink-0 text-primary" aria-hidden="true" />
            </div>

            {/* Full Export */}
            <div className="space-y-3 rounded-2xl border border-border bg-background/60 p-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("account.fullExportTitle")}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {t("account.fullExportDesc")}
                </p>
              </div>

              {exportProgress && (
                <LazyHonestProgressBar
                  title={exportProgress.title}
                  steps={exportProgress.steps}
                  percent={exportProgress.percent}
                  compact
                />
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleFullExport("json")}
                  data-testid="account-export-json-btn"
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-muted disabled:opacity-60"
                >
                  <FileJson className="size-4 text-primary" aria-hidden="true" />
                  <span>{t("account.exportFullJsonButton")}</span>
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleFullExport("xlsx")}
                  data-testid="account-export-excel-btn"
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-muted disabled:opacity-60"
                >
                  <FileSpreadsheet className="size-4 text-primary" aria-hidden="true" />
                  <span>{t("account.exportFullExcelButton")}</span>
                </button>
                <Link
                  href="/security"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-4 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Lock className="size-3.5" aria-hidden="true" />
                  <span>{t("account.keepAccountResetLink")}</span>
                </Link>
              </div>

              {exportError && (
                <p role="alert" className="text-xs font-medium text-expense">
                  {exportError}
                </p>
              )}
              {exportStatus && (
                <p
                  role="status"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-income"
                >
                  <Check className="size-4" aria-hidden="true" />
                  <span>{exportStatus}</span>
                </p>
              )}
            </div>

            {/* Delete Account (7-day grace window) */}
            <div className="space-y-3 rounded-2xl border border-destructive/35 bg-expense-muted/20 p-4">
              <div className="flex items-start gap-2.5">
                <ShieldAlert
                  className="mt-0.5 size-4 shrink-0 text-expense"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-foreground">
                    {t("account.deleteAccountTitle")}
                  </h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t("account.deleteAccountDesc")}
                  </p>
                </div>
              </div>

              {deletionSchedFor ? (
                <div
                  data-testid="deletion-grace-panel"
                  className="space-y-3 rounded-xl border border-destructive/40 bg-card p-4"
                >
                  <p className="text-xs font-semibold text-expense">
                    {t("account.deletionScheduledNotice", {
                      date: deletionSchedFor.slice(0, 10),
                    })}
                  </p>
                  {deletionReqAt && (
                    <p className="text-[11px] text-muted-foreground">
                      {t("account.deletionRequestedAtLabel", {
                        date: deletionReqAt.slice(0, 10),
                      })}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={deleteBusy}
                    onClick={() => void handleCancelDeletion()}
                    data-testid="cancel-deletion-btn"
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60"
                  >
                    <span>{t("account.cancelDeletionButton")}</span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleOpenDeleteDialog} className="space-y-3">
                  <label
                    htmlFor="delete-account-confirm"
                    className="block text-xs font-medium text-foreground"
                  >
                    {t("account.deleteConfirmLabel")}
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      id="delete-account-confirm"
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder="DELETE ACCOUNT"
                      data-testid="delete-account-confirm-input"
                      className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-card px-3 font-mono text-sm"
                    />
                    <button
                      type="submit"
                      disabled={deleteBusy}
                      data-testid="delete-account-request-btn"
                      className="min-h-11 cursor-pointer rounded-xl bg-destructive px-4 text-xs font-bold text-destructive-foreground hover:opacity-90 disabled:opacity-60"
                    >
                      {t("account.deleteAccountButton")}
                    </button>
                  </div>
                </form>
              )}

              {householdOwnerBlocked && (
                <div
                  role="alert"
                  data-testid="household-blocker-notice"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning-muted p-3 text-xs text-warning"
                >
                  <span>{t("account.householdOwnerBlockError")}</span>
                  <Link
                    href="/household"
                    className="inline-flex min-h-9 items-center rounded-lg bg-card px-3 font-semibold text-foreground underline"
                  >
                    {t("account.manageHouseholdLink")}
                  </Link>
                </div>
              )}

              {deleteError && !householdOwnerBlocked && (
                <p role="alert" className="text-xs font-medium text-expense">
                  {deleteError}
                </p>
              )}
              {deleteStatus && (
                <p
                  role="status"
                  className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
                >
                  {deleteStatus}
                </p>
              )}
            </div>
          </section>

          <section
            aria-label={t("common.privacyPolicy")}
            className="card-gold-surface flex flex-wrap items-center gap-2 rounded-3xl bg-card p-4"
          >
            <Link
              href="/privacy"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              <span>{t("common.privacyPolicy")}</span>
            </Link>
            <Link
              href="/terms"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              <span>{t("common.termsOfService")}</span>
            </Link>
            <Link
              href="/help"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              <span>{t("nav.helpSupport")}</span>
            </Link>
          </section>
        </div>
      </div>

      {/* Native <dialog> confirmations following modern-web-guidance */}
      <dialog
        ref={signOutDialogRef}
        aria-labelledby="signout-all-dialog-title"
        className="m-auto w-[min(92vw,420px)] rounded-3xl border border-border bg-card p-6 text-foreground shadow-2xl backdrop:bg-black/60"
      >
        <h2 id="signout-all-dialog-title" className="text-base font-bold">
          {t("account.signOutAllConfirmTitle")}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {t("account.signOutAllConfirmBody")}
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => signOutDialogRef.current?.close()}
            className="min-h-11 cursor-pointer rounded-xl border border-border px-4 text-xs font-semibold hover:bg-muted"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={signOutAllBusy}
            onClick={() => void handleConfirmSignOutAll()}
            data-testid="confirm-sign-out-all-btn"
            className="min-h-11 cursor-pointer rounded-xl bg-destructive px-4 text-xs font-bold text-destructive-foreground hover:opacity-90 disabled:opacity-60"
          >
            {t("account.signOutAllButton")}
          </button>
        </div>
      </dialog>

      <dialog
        ref={deleteDialogRef}
        aria-labelledby="delete-account-dialog-title"
        className="m-auto w-[min(92vw,440px)] rounded-3xl border border-border bg-card p-6 text-foreground shadow-2xl backdrop:bg-black/60"
      >
        <h2
          id="delete-account-dialog-title"
          className="text-base font-bold text-expense"
        >
          {t("account.deleteDialogTitle")}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {t("account.deleteDialogBody")}
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => deleteDialogRef.current?.close()}
            className="min-h-11 cursor-pointer rounded-xl border border-border px-4 text-xs font-semibold hover:bg-muted"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={deleteBusy}
            onClick={() => void handleConfirmAccountDeletion()}
            data-testid="confirm-delete-account-btn"
            className="min-h-11 cursor-pointer rounded-xl bg-destructive px-4 text-xs font-bold text-destructive-foreground hover:opacity-90 disabled:opacity-60"
          >
            {t("account.confirmScheduleDeleteButton")}
          </button>
        </div>
      </dialog>
    </AppShell>
  );
}
