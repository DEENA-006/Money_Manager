"use client";

import { flushSync } from "react-dom";
import type { ResolvedMotionMode } from "@/lib/motion/tokens";

export interface OriginPoint {
  originX: string;
  originY: string;
}

export interface OriginRectSnapshot {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Compute CSS transform-origin percentages relative to a fixed overlay centered
 * or anchored inside the viewport, based on the triggering control's rect.
 */
export function computeOriginFromRect(
  rect: { left: number; top: number; width: number; height: number } | null | undefined,
  viewport?: { width: number; height: number }
): OriginPoint {
  if (!rect) {
    return { originX: "50%", originY: "50%" };
  }
  const vw =
    viewport?.width ?? (typeof window !== "undefined" ? window.innerWidth : 360) ?? 360;
  const vh =
    viewport?.height ??
    (typeof window !== "undefined" ? window.innerHeight : 780) ??
    780;

  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  const xPct = Math.max(5, Math.min(95, Math.round((cx / Math.max(1, vw)) * 100)));
  const yPct = Math.max(5, Math.min(95, Math.round((cy / Math.max(1, vh)) * 100)));

  return { originX: `${xPct}%`, originY: `${yPct}%` };
}

export function getElementRectSnapshot(
  el: HTMLElement | null | undefined
): { left: number; top: number; width: number; height: number } | null {
  if (!el || typeof el.getBoundingClientRect !== "function") return null;
  const r = el.getBoundingClientRect();
  return {
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
  };
}

interface DocumentWithViewTransition {
  startViewTransition?: (callback: () => void) => {
    finished?: Promise<void>;
    ready?: Promise<void>;
  };
}

/**
 * Runs a DOM state update inside `document.startViewTransition` when in `full`
 * motion mode and supported by the browser. Falls back cleanly otherwise.
 */
export function runWithViewTransition(
  mode: ResolvedMotionMode,
  updateDom: () => void,
  onFinished?: () => void
): void {
  if (mode !== "full" || typeof document === "undefined") {
    updateDom();
    onFinished?.();
    return;
  }

  const doc = document as unknown as DocumentWithViewTransition;
  if (typeof doc.startViewTransition !== "function") {
    updateDom();
    onFinished?.();
    return;
  }

  try {
    const vt = doc.startViewTransition(() => {
      flushSync(() => {
        updateDom();
      });
    });
    if (vt?.finished && typeof vt.finished.finally === "function") {
      void vt.finished.finally(() => {
        onFinished?.();
      });
    } else {
      onFinished?.();
    }
  } catch {
    updateDom();
    onFinished?.();
  }
}
