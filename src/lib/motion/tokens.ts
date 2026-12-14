export const MOTION_DURATIONS = {
  fast: 120,
  base: 220,
  slow: 360,
} as const;

export const MOTION_EASING = {
  standard: "cubic-bezier(0.2, 0, 0, 1)",
  emphasized: "cubic-bezier(0.22, 1, 0.36, 1)",
  exit: "cubic-bezier(0.4, 0, 1, 1)",
} as const;

export const MOTION_SPRINGS = {
  gentle: { stiffness: 260, damping: 26, mass: 1 },
  snappy: { stiffness: 380, damping: 30, mass: 0.85 },
} as const;

export type MotionPreference = "full" | "reduced" | "off";
export type ResolvedMotionMode = "full" | "reduced" | "off";

export const ANIMATION_STORAGE_KEY = "mm_animations";
export const ANIMATION_CHANGE_EVENT = "mm:animations-change";

export const MOTION_PREFERENCE_OPTIONS: readonly MotionPreference[] = [
  "full",
  "reduced",
  "off",
];

export function isValidMotionPreference(value: unknown): value is MotionPreference {
  return value === "full" || value === "reduced" || value === "off";
}

/**
 * Resolve effective motion mode by combining the device setting with the OS
 * `prefers-reduced-motion` media query.
 * - `"off"` always disables every transition and animation.
 * - OS reduced motion downgrades `"full"` -> `"reduced"` (short fade only).
 */
export function resolveMotionMode({
  preference,
  osReducedMotion,
}: {
  preference: MotionPreference;
  osReducedMotion: boolean;
}): ResolvedMotionMode {
  if (preference === "off") return "off";
  if (preference === "reduced" || osReducedMotion) return "reduced";
  return "full";
}

export function getMotionDurationMs(
  mode: ResolvedMotionMode,
  token: keyof typeof MOTION_DURATIONS
): number {
  if (mode === "off") return 0;
  if (mode === "reduced")
    return Math.min(MOTION_DURATIONS[token], MOTION_DURATIONS.fast);
  return MOTION_DURATIONS[token];
}

export function getStoredMotionPreference(): MotionPreference {
  if (typeof window === "undefined") return "full";
  try {
    const raw = window.localStorage.getItem(ANIMATION_STORAGE_KEY);
    return isValidMotionPreference(raw) ? raw : "full";
  } catch {
    return "full";
  }
}

export function setStoredMotionPreference(next: MotionPreference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ANIMATION_STORAGE_KEY, next);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  syncMotionAttributeOnDocument(next);
  window.dispatchEvent(new Event(ANIMATION_CHANGE_EVENT));
}

export function detectOsReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function syncMotionAttributeOnDocument(
  preference?: MotionPreference,
  osReducedMotion?: boolean
): ResolvedMotionMode {
  const pref = preference ?? getStoredMotionPreference();
  const osReduced = osReducedMotion ?? detectOsReducedMotion();
  const mode = resolveMotionMode({ preference: pref, osReducedMotion: osReduced });
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    if (root.getAttribute("data-motion") !== mode) {
      root.setAttribute("data-motion", mode);
    }
    if (root.getAttribute("data-motion-pref") !== pref) {
      root.setAttribute("data-motion-pref", pref);
    }
  }
  return mode;
}
