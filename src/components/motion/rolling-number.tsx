"use client";

import * as React from "react";
import type { AppLocale } from "@/config/app";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import { minorToDecimalString, parseDecimalMoneyToMinor } from "@/lib/money/amount";
import { useMotion } from "@/lib/motion/use-motion";
import { cn } from "@/lib/utils";

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Computes an interpolated integer minor-unit bigint between `from` and `to`
 * at normalized progress `t` in [0, 1] without floating-point money drift.
 */
export function interpolateMinorAmount(from: bigint, to: bigint, t: number): bigint {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const delta = to - from;
  const scaled = BigInt(Math.round(Math.max(0, Math.min(1, t)) * 1000));
  return from + (delta * scaled) / BigInt(1000);
}

export const RollingCurrency = React.memo(function RollingCurrency({
  value,
  currency,
  numberFormat,
  locale,
  ready = true,
  durationMs = 480,
  className,
}: {
  value: string;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  ready?: boolean;
  durationMs?: number;
  className?: string;
}) {
  const { mode } = useMotion();
  const formattedTarget = React.useMemo(
    () => formatCurrency(value, { currency, numberFormat, locale }),
    [value, currency, numberFormat, locale]
  );

  // Non-null only while actively rolling in `full` mode; settles back to `null` (exact formattedTarget).
  const [rollingText, setRollingText] = React.useState<{
    target: string;
    text: string;
  } | null>(null);
  const [fading, setFading] = React.useState(false);

  const prevTargetRef = React.useRef<{ initialized: boolean; raw: string } | null>(
    null
  );

  React.useEffect(() => {
    // Never roll or run BigInt parses on initial mount / skeleton reveal
    if (!ready) {
      prevTargetRef.current = { initialized: false, raw: value };
      return;
    }

    if (!prevTargetRef.current || !prevTargetRef.current.initialized) {
      prevTargetRef.current = { initialized: true, raw: value };
      return;
    }

    const prevRaw = prevTargetRef.current.raw;
    prevTargetRef.current.raw = value;

    if (prevRaw === value || mode === "off") return;

    const fromMinor = parseDecimalMoneyToMinor(prevRaw, currency);
    const nextMinor = parseDecimalMoneyToMinor(value, currency);
    if (fromMinor === nextMinor) return;

    if (mode === "reduced") {
      const tStart = window.setTimeout(() => setFading(true), 0);
      const tEnd = window.setTimeout(() => setFading(false), 140);
      return () => {
        window.clearTimeout(tStart);
        window.clearTimeout(tEnd);
      };
    }

    let rafId = 0;
    const startTs = performance.now();
    const total = Math.max(400, Math.min(600, durationMs));

    const tick = (now: number) => {
      const elapsed = now - startTs;
      const progress = Math.min(1, elapsed / total);
      const eased = easeOutCubic(progress);

      if (progress >= 1) {
        setRollingText(null);
        return;
      }

      const midMinor = interpolateMinorAmount(fromMinor, nextMinor, eased);
      const midDecimal = minorToDecimalString(midMinor, currency);
      setRollingText({
        target: formattedTarget,
        text: formatCurrency(midDecimal, { currency, numberFormat, locale }),
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [value, currency, numberFormat, locale, formattedTarget, ready, mode, durationMs]);

  const activeText =
    mode === "full" && rollingText && rollingText.target === formattedTarget
      ? rollingText.text
      : formattedTarget;

  return (
    <span
      aria-label={formattedTarget}
      className={cn(
        "tabular-nums",
        fading && mode === "reduced" && "mm-reduced-crossfade",
        className
      )}
    >
      {activeText}
    </span>
  );
});

export const RollingPercent = React.memo(function RollingPercent({
  value,
  suffix = "%",
  ready = true,
  durationMs = 460,
  className,
}: {
  value: number;
  suffix?: string;
  ready?: boolean;
  durationMs?: number;
  className?: string;
}) {
  const { mode } = useMotion();
  const safeTarget = Number.isFinite(value) ? Math.round(value) : 0;
  const formattedTarget = `${safeTarget}${suffix}`;
  const [rollingVal, setRollingVal] = React.useState<{
    target: number;
    num: number;
  } | null>(null);
  const [fading, setFading] = React.useState(false);
  const prevRef = React.useRef<{ initialized: boolean; val: number } | null>(null);

  React.useEffect(() => {
    if (!ready) {
      prevRef.current = { initialized: false, val: safeTarget };
      return;
    }
    if (!prevRef.current || !prevRef.current.initialized) {
      prevRef.current = { initialized: true, val: safeTarget };
      return;
    }

    const fromVal = prevRef.current.val;
    prevRef.current.val = safeTarget;

    if (fromVal === safeTarget || mode === "off") return;

    if (mode === "reduced") {
      const tStart = window.setTimeout(() => setFading(true), 0);
      const tEnd = window.setTimeout(() => setFading(false), 140);
      return () => {
        window.clearTimeout(tStart);
        window.clearTimeout(tEnd);
      };
    }

    let rafId = 0;
    const startTs = performance.now();
    const total = Math.max(400, Math.min(600, durationMs));

    const tick = (now: number) => {
      const elapsed = now - startTs;
      const progress = Math.min(1, elapsed / total);
      const eased = easeOutCubic(progress);
      if (progress >= 1) {
        setRollingVal(null);
        return;
      }
      setRollingVal({
        target: safeTarget,
        num: Math.round(fromVal + (safeTarget - fromVal) * eased),
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [safeTarget, ready, mode, durationMs]);

  const activeDisplay =
    mode === "full" && rollingVal && rollingVal.target === safeTarget
      ? rollingVal.num
      : safeTarget;

  return (
    <span
      aria-label={formattedTarget}
      className={cn(
        "tabular-nums",
        fading && mode === "reduced" && "mm-reduced-crossfade",
        className
      )}
    >
      {activeDisplay}
      {suffix}
    </span>
  );
});
