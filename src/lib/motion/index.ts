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
export {
  computeOriginFromRect,
  getElementRectSnapshot,
  runWithViewTransition,
  type OriginPoint,
  type OriginRectSnapshot,
} from "@/lib/motion/view-transition";
export { useChangedHighlight } from "@/lib/motion/use-changed-highlight";
export {
  applyRubberBandDrag,
  shouldDismissSheetOnRelease,
  useSheetGesture,
} from "@/lib/motion/use-sheet-gesture";
export {
  CELEBRATED_MILESTONES_PREFIX,
  claimNextUncelebratedMilestone,
  evaluateGoalReachedMilestone,
  evaluateSavingsTargetMilestone,
  evaluateStreakMilestone,
  evaluateUnderBudgetMilestone,
  hasCelebratedMilestone,
  markMilestoneCelebrated,
  milestoneStorageKey,
  type MilestoneEvent,
} from "@/lib/motion/milestones";
