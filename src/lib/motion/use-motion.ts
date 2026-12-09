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

function subscribeMotionStore(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === ANIMATION_STORAGE_KEY) {
      syncMotionAttributeOnDocument();
      onStoreChange();
    }
  };
  const onCustom = () => {
    syncMotionAttributeOnDocument();
    onStoreChange();
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(ANIMATION_CHANGE_EVENT, onCustom);

  const mq =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
  const onMqChange = () => {
    syncMotionAttributeOnDocument();
    onStoreChange();
  };
  mq?.addEventListener("change", onMqChange);

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(ANIMATION_CHANGE_EVENT, onCustom);
    mq?.removeEventListener("change", onMqChange);
  };
}

function getPreferenceSnapshot(): MotionPreference {
  return getStoredMotionPreference();
}

function getServerPreferenceSnapshot(): MotionPreference {
  return "full";
}

function getOsReducedSnapshot(): boolean {
  return detectOsReducedMotion();
}

function getServerOsReducedSnapshot(): boolean {
  return false;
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
  const preference = React.useSyncExternalStore(
    subscribeMotionStore,
    getPreferenceSnapshot,
    getServerPreferenceSnapshot
  );
  const osReducedMotion = React.useSyncExternalStore(
    subscribeMotionStore,
    getOsReducedSnapshot,
    getServerOsReducedSnapshot
  );

  const mode = resolveMotionMode({ preference, osReducedMotion });

  React.useEffect(() => {
    syncMotionAttributeOnDocument(preference, osReducedMotion);
  }, [preference, osReducedMotion]);

  const setPreference = React.useCallback((next: MotionPreference) => {
    setStoredMotionPreference(next);
  }, []);

  return React.useMemo(
    () => ({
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
      setPreference,
    }),
    [mode, osReducedMotion, preference, setPreference]
  );
}
