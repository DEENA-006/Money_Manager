"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  LoaderCircle,
  Smartphone,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import { formatDateInTimezone } from "@/lib/datetime/timezone";
import {
  refreshNotificationSnapshot,
  usePwaInstallState,
} from "@/lib/pwa/install-prompt";
import {
  describeUserAgent,
  getCurrentPushEndpointHash,
  subscribeBrowserToPush,
  type PushDeviceSummary,
} from "@/lib/push/client-subscribe";

interface PushPermissionCardProps {
  timezone: string;
}

export function PushPermissionCard({ timezone }: PushPermissionCardProps) {
  const { locale, t } = useI18n();
  const pwa = usePwaInstallState();
  const bcp47 = LOCALE_LABELS[locale]?.bcp47 ?? "en-US";

  const [devices, setDevices] = React.useState<PushDeviceSummary[]>([]);
  const [currentEndpointHash, setCurrentEndpointHash] = React.useState<string | null>(
    null
  );
  const [pushConfigured, setPushConfigured] = React.useState(true);
  const [vapidPublicKey, setVapidPublicKey] = React.useState<string | null>(null);
  const [loadingDevices, setLoadingDevices] = React.useState(true);
  const [subscribing, setSubscribing] = React.useState(false);
  const [removingId, setRemovingId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const fetchDevicesPayload = React.useCallback(async () => {
    try {
      const res = await fetch("/api/push/subscriptions", {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) return null;
      return (await res.json()) as {
        devices?: PushDeviceSummary[];
        pushConfigured?: boolean;
        vapidPublicKey?: string | null;
      };
    } catch {
      return null;
    }
  }, []);

  const loadDevices = React.useCallback(async () => {
    const body = await fetchDevicesPayload();
    if (body) {
      setDevices(body.devices ?? []);
      setPushConfigured(Boolean(body.pushConfigured));
      setVapidPublicKey(body.vapidPublicKey ?? null);
    }
    setLoadingDevices(false);
  }, [fetchDevicesPayload]);

  React.useEffect(() => {
    let active = true;
    const init = async () => {
      const [body, localHash] = await Promise.all([
        fetchDevicesPayload(),
        getCurrentPushEndpointHash(),
      ]);
      if (!active) return;
      if (body) {
        setDevices(body.devices ?? []);
        setPushConfigured(Boolean(body.pushConfigured));
        setVapidPublicKey(body.vapidPublicKey ?? null);
      }
      setCurrentEndpointHash(localHash);
      setLoadingDevices(false);
    };
    void init();
    return () => {
      active = false;
    };
  }, [fetchDevicesPayload]);

  const handleEnablePush = async () => {
    setFeedback(null);
    setSubscribing(true);
    try {
      const result = await subscribeBrowserToPush(vapidPublicKey);
      refreshNotificationSnapshot();

      if (result.ok) {
        setFeedback({
          kind: "success",
          text: t("push.enabledSuccess"),
        });
        await loadDevices();
        return;
      }

      if (result.reason === "denied") {
        setFeedback({ kind: "error", text: t("push.deniedHelp") });
      } else if (result.reason === "not_configured") {
        setFeedback({ kind: "error", text: t("push.notConfiguredHelp") });
      } else if (result.reason === "unsupported") {
        setFeedback({ kind: "error", text: t("push.unsupportedHelp") });
      } else {
        setFeedback({ kind: "error", text: t("push.enableError") });
      }
    } finally {
      setSubscribing(false);
    }
  };

  const handleRemoveDevice = async (id: string) => {
    setRemovingId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/push/subscriptions/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setDevices((prev) => prev.filter((d) => d.id !== id));
        setFeedback({ kind: "success", text: t("push.deviceRemoved") });
      }
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div
      className="space-y-4 rounded-2xl border border-border bg-background/60 p-4"
      data-testid="push-permission-card"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Bell className="size-4 text-primary" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-foreground">{t("push.title")}</h3>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t("push.prePromptExplanation")}
          </p>
        </div>

        <Link
          href="/install"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
        >
          <Smartphone className="size-3.5 text-primary" aria-hidden="true" />
          <span>{t("push.installGuideLink")}</span>
        </Link>
      </div>

      {/* Capability & permission status notices */}
      {pwa.isClient && pwa.isIosBrowserNotInstalled ? (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning-muted p-3 text-xs text-warning"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">{t("push.iosInstallRequiredTitle")}</p>
            <p>{t("push.iosInstallRequiredBody")}</p>
            <Link href="/install" className="inline-block font-bold underline">
              {t("push.viewInstallSteps")}
            </Link>
          </div>
        </div>
      ) : pwa.isClient && !pwa.pushSupported ? (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/60 p-3 text-xs text-muted-foreground"
        >
          <BellOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{t("push.unsupportedHelp")}</span>
        </div>
      ) : pwa.isClient && pwa.notificationPermission === "denied" ? (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-expense/30 bg-expense-muted p-3 text-xs text-expense"
        >
          <BellOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{t("push.deniedHelp")}</span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={subscribing || !pushConfigured}
            onClick={() => void handleEnablePush()}
            data-testid="enable-notifications-button"
            className="btn-brand-primary inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
          >
            {subscribing ? (
              <LoaderCircle
                className="size-4 motion-safe:animate-spin"
                aria-hidden="true"
              />
            ) : (
              <Bell className="size-4" aria-hidden="true" />
            )}
            <span>
              {pwa.notificationPermission === "granted"
                ? t("push.syncThisDeviceButton")
                : t("push.enableButton")}
            </span>
          </button>

          {pwa.notificationPermission === "granted" && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-income">
              <CheckCircle2 className="size-4" aria-hidden="true" />
              <span>{t("push.permissionGranted")}</span>
            </span>
          )}

          {!pushConfigured && (
            <span className="text-xs text-muted-foreground">
              {t("push.notConfiguredHelp")}
            </span>
          )}
        </div>
      )}

      {feedback && (
        <p
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`rounded-xl px-3 py-2 text-xs font-medium ${
            feedback.kind === "error"
              ? "bg-expense-muted text-expense"
              : "bg-income-muted text-income"
          }`}
        >
          {feedback.text}
        </p>
      )}

      {/* Registered devices list */}
      <div className="space-y-2 border-t border-border pt-3">
        <p className="text-xs font-semibold text-foreground">
          {t("push.devicesTitle")}
        </p>

        {loadingDevices ? (
          <p className="text-xs text-muted-foreground">{t("common.loading")}</p>
        ) : devices.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("push.devicesEmpty")}</p>
        ) : (
          <ul className="space-y-2" data-testid="push-devices-list">
            {devices.map((device) => {
              const isThisDevice = Boolean(
                currentEndpointHash &&
                device.endpoint_hash &&
                device.endpoint_hash === currentEndpointHash
              );
              return (
                <li
                  key={device.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {describeUserAgent(device.user_agent)}
                      </p>
                      {isThisDevice && (
                        <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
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
                    disabled={removingId === device.id}
                    onClick={() => void handleRemoveDevice(device.id)}
                    aria-label={t("push.removeDeviceAria")}
                    data-testid={`remove-push-device-${device.id}`}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-xl border border-border px-3 text-xs font-medium text-expense hover:bg-expense-muted disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    <span>{t("push.removeDevice")}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
