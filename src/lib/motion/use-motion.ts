"use client";

import * as React from "react";
import {
  ANIMATION_CHANGE_EVENT,
  ANIMATION_STORAGE_KEY,
  MOTION_DURATIONS,
  MOTION_EASING,
  MOTION_SPRINGS,
  detectOsReducedMotion,
  getMotionDurationMs,
  getStoredMotionPreference,
  resolveMotionMode,
  setStoredMotionPreference,
  syncMotionAttributeOnDocument,
  type MotionPreference,
  type ResolvedMotionMode,
} from "@/lib/motion/tokens";

const MOTION_RESULT_CACHE = new Map<string, UseMotionResult>();
const STORE_LISTENERS = new Set<() => void>();
let storeCleanup: (() => void) | null = null;
let lastSyncedSnapshot = "";

function emitMotionChange() {
  for (const listener of STORE_LISTENERS) {
    listener();
  }
}

function attachGlobalMotionListeners() {
  if (typeof window === "undefined" || storeCleanup) return;

  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === ANIMATION_STORAGE_KEY) {
      syncMotionAttributeOnDocument();
      emitMotionChange();
    }
  };
  const onCustom = () => {
    syncMotionAttributeOnDocument();
    emitMotionChange();
  };
  const mq =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
  const onMqChange = () => {
    syncMotionAttributeOnDocument();
    emitMotionChange();
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(ANIMATION_CHANGE_EVENT, onCustom);
  mq?.addEventListener("change", onMqChange);

  storeCleanup = () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(ANIMATION_CHANGE_EVENT, onCustom);
    mq?.removeEventListener("change", onMqChange);
    storeCleanup = null;
  };
}

function subscribeMotionStore(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  STORE_LISTENERS.add(onStoreChange);
  attachGlobalMotionListeners();
  return () => {
    STORE_LISTENERS.delete(onStoreChange);
    if (STORE_LISTENERS.size === 0 && storeCleanup) {
      storeCleanup();
    }
  };
}

function getMotionSnapshotKey(): string {
  const pref = getStoredMotionPreference();
  const osReduced = detectOsReducedMotion();
  return `${pref}|${osReduced ? "1" : "0"}`;
}

function getServerMotionSnapshotKey(): string {
  return "full|0";
}

const stableSetPreference = (next: MotionPreference) => {
  setStoredMotionPreference(next);
};

function getMotionResultForKey(key: string): UseMotionResult {
  const cached = MOTION_RESULT_CACHE.get(key);
  if (cached) return cached;

  const [rawPref, rawOs] = key.split("|");
  const preference: MotionPreference =
    rawPref === "reduced" || rawPref === "off" ? rawPref : "full";
  const osReducedMotion = rawOs === "1";
  const mode = resolveMotionMode({ preference, osReducedMotion });

  const result: UseMotionResult = {
    preference,
    mode,
    isFull: mode === "full",
    isReduced: mode === "reduced",
    isOff: mode === "off",
    shouldAnimate: mode !== "off",
    osReducedMotion,
    durations: {
      fast: getMotionDurationMs(mode, "fast"),
      base: getMotionDurationMs(mode, "base"),
      slow: getMotionDurationMs(mode, "slow"),
    },
    easing: MOTION_EASING,
    springs: MOTION_SPRINGS,
    setPreference: stableSetPreference,
  };
  MOTION_RESULT_CACHE.set(key, result);
  return result;
}

export interface UseMotionResult {
  preference: MotionPreference;
  mode: ResolvedMotionMode;
  isFull: boolean;
  isReduced: boolean;
  isOff: boolean;
  shouldAnimate: boolean;
  osReducedMotion: boolean;
  durations: {
    fast: number;
    base: number;
    slow: number;
  };
  easing: typeof MOTION_EASING;
  springs: typeof MOTION_SPRINGS;
  setPreference: (next: MotionPreference) => void;
}

export function useMotion(): UseMotionResult {
  const key = React.useSyncExternalStore(
    subscribeMotionStore,
    getMotionSnapshotKey,
    getServerMotionSnapshotKey
  );

  React.useEffect(() => {
    if (
      typeof document !== "undefined" &&
      (lastSyncedSnapshot !== key ||
        !document.documentElement.hasAttribute("data-motion"))
    ) {
      lastSyncedSnapshot = key;
      const [rawPref, rawOs] = key.split("|");
      const pref: MotionPreference =
        rawPref === "reduced" || rawPref === "off" ? rawPref : "full";
      syncMotionAttributeOnDocument(pref, rawOs === "1");
    }
  }, [key]);

  return getMotionResultForKey(key);
}
