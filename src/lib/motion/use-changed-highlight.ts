"use client";

import * as React from "react";
import { useMotion } from "@/lib/motion/use-motion";

/**
 * Emits a temporary `true` pulse when `signature` changes AFTER initial data
 * settles, automatically clearing after `durationMs`. Disabled when `Animations = Off`.
 */
export function useChangedHighlight(
  signature: string | number | boolean | null | undefined,
  ready = true,
  durationMs = 650
): boolean {
  const { isOff } = useMotion();
  const prevRef = React.useRef<{ initialized: boolean; sig: typeof signature }>({
    initialized: false,
    sig: signature,
  });
  const [highlighted, setHighlighted] = React.useState(false);

  React.useEffect(() => {
    if (!ready) return;

    if (!prevRef.current.initialized) {
      prevRef.current = { initialized: true, sig: signature };
      return;
    }

    if (prevRef.current.sig === signature) return;
    prevRef.current.sig = signature;

    if (isOff) return;

    const startTimer = window.setTimeout(() => {
      setHighlighted(true);
    }, 0);
    const clearTimer = window.setTimeout(() => {
      setHighlighted(false);
    }, durationMs);

    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(clearTimer);
    };
  }, [signature, ready, isOff, durationMs]);

  return isOff ? false : highlighted;
}
