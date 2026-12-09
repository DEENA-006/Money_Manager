export {
  ANIMATION_CHANGE_EVENT,
  ANIMATION_STORAGE_KEY,
  MOTION_DURATIONS,
  MOTION_EASING,
  MOTION_PREFERENCE_OPTIONS,
  MOTION_SPRINGS,
  detectOsReducedMotion,
  getMotionDurationMs,
  getStoredMotionPreference,
  isValidMotionPreference,
  resolveMotionMode,
  setStoredMotionPreference,
  syncMotionAttributeOnDocument,
  type MotionPreference,
  type ResolvedMotionMode,
} from "@/lib/motion/tokens";
export { useMotion, type UseMotionResult } from "@/lib/motion/use-motion";
