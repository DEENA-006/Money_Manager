"use client";

import * as React from "react";
import type { ResolvedMotionMode } from "@/lib/motion/tokens";

/**
 * Pure rubber-band resistance curve for overscrolling bottom sheets.
 */
export function applyRubberBandDrag(deltaPx: number, maxStretchPx = 42): number {
  if (!Number.isFinite(deltaPx) || deltaPx === 0) return 0;
  const sign = deltaPx < 0 ? -1 : 1;
  const abs = Math.abs(deltaPx);
  const damped = (abs * maxStretchPx) / (abs + maxStretchPx * 1.4);
  return Math.round(sign * damped);
}

/**
 * Evaluates whether a downward swipe release should dismiss a bottom sheet
 * based on distance OR vertical velocity (flick).
 */
export function shouldDismissSheetOnRelease({
  dy,
  velocityY,
  distanceThresholdPx = 88,
  velocityThresholdPxPerMs = 0.52,
}: {
  dy: number;
  velocityY: number;
  distanceThresholdPx?: number;
  velocityThresholdPxPerMs?: number;
}): boolean {
  if (dy <= 16) return false;
  if (dy >= distanceThresholdPx) return true;
  return velocityY >= velocityThresholdPxPerMs && dy >= 36;
}

export function useSheetGesture({
  open,
  mode,
  panelRef,
  onDismiss,
}: {
  open: boolean;
  mode: ResolvedMotionMode;
  panelRef: React.RefObject<HTMLElement | null>;
  onDismiss: () => void;
}) {
  const [dragY, setDragY] = React.useState(0);
  const [isDragging, setIsDragging] = React.useState(false);

  const gestureRef = React.useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    engaged: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    engaged: false,
  });

  React.useEffect(() => {
    if (!open) {
      const t = window.setTimeout(() => {
        setDragY(0);
        setIsDragging(false);
      }, 0);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  const onPointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!open || mode === "off") return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [data-no-sheet-drag]")) {
        return;
      }

      const now = e.timeStamp || performance.now();
      gestureRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastY: e.clientY,
        lastTime: now,
        velocityY: 0,
        engaged: false,
      };
    },
    [mode, open]
  );

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const g = gestureRef.current;
      if (!g.active || g.pointerId !== e.pointerId || mode === "off") return;

      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      const el = panelRef.current;

      if (!g.engaged) {
        // Yield to horizontal gestures or normal internal vertical scroll when scrolled down.
        if (Math.abs(dx) > 10 && Math.abs(dx) >= Math.abs(dy)) {
          g.active = false;
          return;
        }
        if (Math.abs(dy) < 10) return;
        const atTop = !el || el.scrollTop <= 1;
        const atBottom = !el || el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
        if (dy > 0 && !atTop) {
          g.active = false;
          return;
        }
        if (dy < 0 && !atBottom) {
          g.active = false;
          return;
        }
        g.engaged = true;
        setIsDragging(true);
      }

      const now = e.timeStamp || performance.now();
      const dt = Math.max(1, now - g.lastTime);
      g.velocityY = (e.clientY - g.lastY) / dt;
      g.lastY = e.clientY;
      g.lastTime = now;

      if (mode === "reduced") {
        // Reduced mode suppresses rubber-band displacement while keeping flick close working cleanly.
        return;
      }

      if (dy > 0) {
        // Direct follow up to 80px, then damped rubber-band pull.
        const visualDy = dy <= 80 ? dy : 80 + applyRubberBandDrag(dy - 80, 56);
        setDragY(Math.round(visualDy));
      } else {
        // Gentle upward rubber-band stretch past top/bottom boundary.
        setDragY(applyRubberBandDrag(dy, 24));
      }
    },
    [mode, panelRef]
  );

  const endGesture = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const g = gestureRef.current;
      if (!g.active || g.pointerId !== e.pointerId) return;
      const dy = e.clientY - g.startY;
      const engaged = g.engaged;
      const velocityY = g.velocityY;

      g.active = false;
      g.engaged = false;
      g.pointerId = null;
      setIsDragging(false);

      if (engaged && shouldDismissSheetOnRelease({ dy, velocityY })) {
        setDragY(0);
        onDismiss();
        return;
      }
      setDragY(0);
    },
    [onDismiss]
  );

  const sheetGestureProps = {
    onPointerDown,
    onPointerMove,
    onPointerUp: endGesture,
    onPointerCancel: endGesture,
  };

  return {
    dragY,
    isDragging,
    sheetGestureProps,
  };
}
