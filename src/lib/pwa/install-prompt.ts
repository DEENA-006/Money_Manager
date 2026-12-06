"use client";

import * as React from "react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type ClientPlatform = "ios" | "android" | "desktop";

export interface PwaInstallSnapshot {
  isClient: boolean;
  isStandalone: boolean;
  isInstalled: boolean;
  canPromptInstall: boolean;
  platform: ClientPlatform;
  pushSupported: boolean;
  notificationPermission: NotificationPermission | "unsupported";
  isIosBrowserNotInstalled: boolean;
}

const SERVER_SNAPSHOT: PwaInstallSnapshot = {
  isClient: false,
  isStandalone: false,
  isInstalled: false,
  canPromptInstall: false,
  platform: "desktop",
  pushSupported: false,
  notificationPermission: "unsupported",
  isIosBrowserNotInstalled: false,
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedInSession = false;
let listenersBound = false;
let cachedSnapshot: PwaInstallSnapshot = SERVER_SNAPSHOT;
const subscribers = new Set<() => void>();

function notify() {
  for (const listener of subscribers) {
    listener();
  }
}

export function detectClientPlatform(): ClientPlatform {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) || (ua.includes("Mac") && "ontouchend" in document);
  if (isIos) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

function readIsStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const mediaMatch = window.matchMedia?.("(display-mode: standalone)").matches ?? false;
  const iosStandalone =
    typeof navigator !== "undefined" &&
    "standalone" in navigator &&
    Boolean((navigator as unknown as { standalone?: boolean }).standalone);
  return mediaMatch || iosStandalone;
}

function getClientSnapshot(): PwaInstallSnapshot {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;

  const isStandalone = readIsStandalone();
  const isInstalled = isStandalone || installedInSession;
  const platform = detectClientPlatform();
  const pushSupported =
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  const notificationPermission: NotificationPermission | "unsupported" =
    typeof window !== "undefined" && "Notification" in window
      ? window.Notification.permission
      : "unsupported";
  const canPromptInstall = Boolean(deferredPrompt) && !isInstalled;
  const isIosBrowserNotInstalled = platform === "ios" && !isStandalone;

  if (
    cachedSnapshot.isClient === true &&
    cachedSnapshot.isStandalone === isStandalone &&
    cachedSnapshot.isInstalled === isInstalled &&
    cachedSnapshot.canPromptInstall === canPromptInstall &&
    cachedSnapshot.platform === platform &&
    cachedSnapshot.pushSupported === pushSupported &&
    cachedSnapshot.notificationPermission === notificationPermission &&
    cachedSnapshot.isIosBrowserNotInstalled === isIosBrowserNotInstalled
  ) {
    return cachedSnapshot;
  }

  cachedSnapshot = {
    isClient: true,
    isStandalone,
    isInstalled,
    canPromptInstall,
    platform,
    pushSupported,
    notificationPermission,
    isIosBrowserNotInstalled,
  };
  return cachedSnapshot;
}

function subscribe(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export function initInstallPromptListeners(): () => void {
  if (typeof window === "undefined" || listenersBound) {
    return () => {};
  }
  listenersBound = true;

  const handleBeforeInstallPrompt = (event: Event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  };

  const handleAppInstalled = () => {
    installedInSession = true;
    deferredPrompt = null;
    notify();
  };

  const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
  const handleDisplayModeChange = () => notify();

  window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
  window.addEventListener("appinstalled", handleAppInstalled);
  mediaQuery?.addEventListener?.("change", handleDisplayModeChange);

  return () => {
    window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.removeEventListener("appinstalled", handleAppInstalled);
    mediaQuery?.removeEventListener?.("change", handleDisplayModeChange);
    listenersBound = false;
  };
}

export function refreshNotificationSnapshot() {
  notify();
}

export async function triggerInstallPrompt(): Promise<
  "accepted" | "dismissed" | "unavailable"
> {
  if (!deferredPrompt) return "unavailable";
  try {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    if (choice.outcome === "accepted") {
      installedInSession = true;
    }
    notify();
    return choice.outcome;
  } catch {
    return "unavailable";
  }
}

export function usePwaInstallState(): PwaInstallSnapshot {
  return React.useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    () => SERVER_SNAPSHOT
  );
}
