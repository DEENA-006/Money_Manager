"use client";

import * as React from "react";
import {
  ArrowRightLeft,
  Check,
  Copy,
  History,
  LogOut,
  MailPlus,
  Trash2,
  UserMinus,
  Users,
} from "lucide-react";
import type { HouseholdBundle } from "@/lib/household/context";
import type { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { WidgetError, WidgetSkeleton } from "@/components/dashboard/shared-card-chrome";
import { cn } from "@/lib/utils";

export function HouseholdSection({
  userId,
  workspace,
  currency,
  variant = "section",
}: {
  userId: string;
  workspace: ReturnType<typeof useWorkspaceData>;
  currency: string;
  variant?: "section" | "page";
}) {
  const { t } = useI18n();
  const [bundle, setBundle] = React.useState<HouseholdBundle | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [busy, setBusy] = React.useState(false);

  const [newHouseholdName, setNewHouseholdName] = React.useState("");
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [lastInviteLink, setLastInviteLink] = React.useState<string | null>(null);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);

  const applyBundle = React.useCallback((next: HouseholdBundle) => {
    setBundle(next);
  }, []);

  React.useEffect(() => {
    let active = true;
    fetch("/api/household", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("household"))))
      .then((data: HouseholdBundle | null) => {
        if (!active) return;
        if (data) {
          setLoadError(false);
          applyBundle(data);
        } else {
          setLoadError(true);
        }
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyBundle, reloadNonce]);

  const handleCreateHousehold = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    if (!newHouseholdName.trim()) {
      setErrorMsg(t("validation.required"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/household", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newHouseholdName.trim(), currency }),
      });
      if (!res.ok) {
        setErrorMsg(t("household.createError"));
        return;
      }
      const next = (await res.json()) as HouseholdBundle;
      applyBundle(next);
      setNewHouseholdName("");
      setStatusMsg(t("household.createdToast"));
      await workspace.reload();
    } finally {
      setBusy(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle?.household) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setLastInviteLink(null);
    if (!inviteEmail.trim()) {
      setErrorMsg(t("auth.errors.invalidEmail"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/household/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          household_id: bundle.household.id,
          email: inviteEmail.trim(),
        }),
      });
      if (!res.ok) {
        setErrorMsg(t("household.inviteError"));
        return;
      }
      const data = (await res.json()) as {
        inviteLink?: string;
        bundle: HouseholdBundle;
      };
      applyBundle(data.bundle);
      setInviteEmail("");
      setLastInviteLink(data.inviteLink ?? null);
      setStatusMsg(t("household.invitedToast"));
    } finally {
      setBusy(false);
    }
  };

  const handleRespondInvite = async (
    invitationId: string,
    decision: "accepted" | "declined"
  ) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/household/invitations/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitation_id: invitationId, decision }),
      });
      if (!res.ok) {
        setErrorMsg(t("household.inviteRespondError"));
        return;
      }
      const next = (await res.json()) as HouseholdBundle;
      applyBundle(next);
      await workspace.reload();
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (targetUserId: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/household/members/${targetUserId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setErrorMsg(t("household.removeMemberError"));
        return;
      }
      const next = (await res.json()) as HouseholdBundle;
      applyBundle(next);
      setStatusMsg(t("household.removedToast"));
      await workspace.reload();
    } finally {
      setBusy(false);
    }
  };

  const handleTransferOwnership = async (targetUserId: string) => {
    if (!bundle?.household) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/household/transfer-ownership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          household_id: bundle.household.id,
          new_owner_user_id: targetUserId,
        }),
      });
      if (!res.ok) {
        setErrorMsg(t("household.transferError"));
        return;
      }
      const next = (await res.json()) as HouseholdBundle;
      applyBundle(next);
      setStatusMsg(t("household.transferredToast"));
      await workspace.reload();
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    const res = await fetch(`/api/household/invite?id=${inviteId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      const next = (await res.json()) as HouseholdBundle;
      applyBundle(next);
    }
  };

  const handleLeaveHousehold = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/household/leave", { method: "POST" });
      if (!res.ok) {
        setErrorMsg(t("household.leaveError"));
        return;
      }
      const next = (await res.json()) as HouseholdBundle;
      applyBundle(next);
      setStatusMsg(t("household.leftToast"));
      await workspace.reload();
    } finally {
      setBusy(false);
    }
  };

  const isPage = variant === "page";

  return (
    <section
      id="household"
      aria-labelledby={isPage ? undefined : "household-section-heading"}
      className={cn(
        "space-y-4 bg-card",
        isPage
          ? "card-soft-surface w-full min-w-0 rounded-[18px] p-5 sm:p-6"
          : "card-gold-surface rounded-3xl p-4 sm:p-5"
      )}
    >
      {!isPage && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="household-section-heading" className="text-base font-semibold">
              {t("household.title")}
            </h2>
            <p className="text-xs text-muted-foreground">{t("household.subtitle")}</p>
          </div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <Users className="size-4" aria-hidden="true" />
          </span>
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="text-xs font-medium text-expense">
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p
          role="status"
          className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
        >
          {statusMsg}
        </p>
      )}

      {/* Pending received invitations */}
      {bundle && bundle.receivedInvitations.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-primary/40 bg-accent/50 p-4">
          <p className="text-xs font-semibold">{t("household.pendingInvitesTitle")}</p>
          <ul className="space-y-2">
            {bundle.receivedInvitations.map((inv) => (
              <li
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold">
                    {inv.household_name || t("household.title")}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {t("household.expiresOn", {
                      date: inv.expires_at.slice(0, 10),
                    })}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRespondInvite(inv.id, "accepted")}
                    className="btn-brand-primary min-h-9 cursor-pointer rounded-lg px-3 text-xs font-bold"
                  >
                    {t("household.acceptButton")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRespondInvite(inv.id, "declined")}
                    className="min-h-9 cursor-pointer rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted"
                  >
                    {t("household.declineButton")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <WidgetSkeleton rows={3} />
      ) : loadError && !bundle ? (
        <WidgetError
          message={t("household.loadError")}
          retryLabel={t("common.retry")}
          onRetry={() => {
            setLoading(true);
            setLoadError(false);
            setReloadNonce((n) => n + 1);
          }}
        />
      ) : !bundle?.household ? (
        <form
          onSubmit={handleCreateHousehold}
          className="space-y-3 rounded-2xl border border-border bg-background/60 p-4"
        >
          <p className="text-xs font-semibold">{t("household.createTitle")}</p>
          <p className="text-xs text-muted-foreground">
            {t("household.createSubtitle")}
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newHouseholdName}
              onChange={(e) => setNewHouseholdName(e.target.value)}
              placeholder={t("household.namePlaceholder")}
              aria-label={t("household.namePlaceholder")}
              className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="btn-gold-gradient min-h-11 cursor-pointer rounded-xl px-4 text-xs font-bold disabled:opacity-60"
            >
              {t("household.createButton")}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          {/* Active Household header */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-background/60 p-4">
            <div>
              <p className="text-sm font-semibold">{bundle.household.name}</p>
              <p className="text-xs text-muted-foreground">
                {bundle.household.my_role === "owner"
                  ? t("household.ownerBadge")
                  : t("household.memberBadge")}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLeaveHousehold()}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-expense hover:bg-expense-muted disabled:opacity-60"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span>
                {bundle.household.my_role === "owner" && bundle.members.length <= 1
                  ? t("household.dissolveButton")
                  : t("household.leaveButton")}
              </span>
            </button>
          </div>

          {/* Members roster */}
          <div className="space-y-2 rounded-2xl border border-border bg-background/60 p-4">
            <p className="text-xs font-semibold">
              {t("household.membersTitle", { count: bundle.members.length })}
            </p>
            <ul className="space-y-2">
              {bundle.members.map((m) => {
                const isSelf = m.user_id === userId;
                const display = m.display_name || m.email || t("household.memberRole");
                return (
                  <li
                    key={m.user_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {display}
                        {isSelf ? ` (${t("household.filterMe")})` : ""}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {m.role === "owner"
                          ? t("household.ownerRole")
                          : t("household.memberRole")}
                        {m.email ? ` · ${m.email}` : ""}
                      </p>
                    </div>
                    {bundle.household?.my_role === "owner" && !isSelf && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTransferOwnership(m.user_id)}
                          data-testid={`transfer-owner-${m.user_id}`}
                          className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
                        >
                          <ArrowRightLeft className="size-3.5" aria-hidden="true" />
                          <span>{t("household.makeOwnerButton")}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveMember(m.user_id)}
                          className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-expense hover:bg-expense-muted disabled:opacity-50"
                        >
                          <UserMinus className="size-3.5" aria-hidden="true" />
                          <span>{t("household.removeMemberButton")}</span>
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {/* Owner invite form */}
            {bundle.household.my_role === "owner" && (
              <form
                onSubmit={handleInviteMember}
                className="space-y-2 border-t border-border pt-3"
              >
                <p className="text-xs font-semibold">{t("household.inviteTitle")}</p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder={t("household.inviteEmailPlaceholder")}
                    aria-label={t("household.inviteEmailPlaceholder")}
                    className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-gold-gradient inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                  >
                    <MailPlus className="size-4" aria-hidden="true" />
                    <span>{t("household.sendInviteButton")}</span>
                  </button>
                </div>

                {lastInviteLink && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs">
                    <span className="min-w-0 flex-1 truncate font-mono">
                      {lastInviteLink}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard
                          ?.writeText(lastInviteLink)
                          .catch(() => {});
                        setCopiedLink(true);
                        window.setTimeout(() => setCopiedLink(false), 1800);
                      }}
                      className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg bg-card px-2.5 font-semibold"
                    >
                      {copiedLink ? (
                        <Check className="size-3.5 text-income" aria-hidden="true" />
                      ) : (
                        <Copy className="size-3.5" aria-hidden="true" />
                      )}
                      <span>{t("household.copyInviteLink")}</span>
                    </button>
                  </div>
                )}

                {bundle.sentInvitations.length > 0 && (
                  <ul className="space-y-1.5 pt-1">
                    {bundle.sentInvitations.map((inv) => (
                      <li
                        key={inv.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-1.5 text-xs"
                      >
                        <span className="truncate">
                          {inv.invited_email} ·{" "}
                          {t("household.expiresOn", {
                            date: inv.expires_at.slice(0, 10),
                          })}
                        </span>
                        <button
                          type="button"
                          aria-label={t("household.revokeInviteAria")}
                          onClick={() => void handleRevokeInvite(inv.id)}
                          className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-expense"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </form>
            )}
          </div>

          {/* Shared Activity Log */}
          <div className="space-y-2 rounded-2xl border border-border bg-background/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <History className="size-4 text-primary" aria-hidden="true" />
                <span>{t("household.activityTitle")}</span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                {t("household.activitySharedOnlyNote")}
              </span>
            </div>

            {bundle.activityLog.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("household.activityEmpty")}
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {bundle.activityLog.map((act) => (
                  <li
                    key={act.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold">
                        {act.actor_name || t("household.memberRole")}
                      </span>{" "}
                      <span className="text-muted-foreground">
                        {t(`household.actions.${act.action}`)}
                      </span>
                      {act.summary && (
                        <span className="ml-1 font-medium text-foreground">
                          · {act.summary}
                        </span>
                      )}
                    </div>
                    <time className="font-mono text-[11px] text-muted-foreground">
                      {act.created_at.slice(0, 16).replace("T", " ")}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
