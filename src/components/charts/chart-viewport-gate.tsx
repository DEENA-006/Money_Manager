"use client";

import * as React from "react";

const emptySubscribe = () => () => {};

/**
 * Gates heavy chart rendering (Recharts SVGs + dynamic JS chunk evaluation) until
 * the fixed-height slot intersects the viewport (and optionally after first user
 * interaction or idle) so initial mobile load and interaction remain fluid with zero CLS.
 *
 * In non-DOM / jsdom test environments without IntersectionObserver, renders
 * immediately so unit tests stay synchronous and deterministic.
 */
export function ChartViewportGate({
  minHeight,
  rootMargin = "0px",
  deferUntilActive = false,
  className,
  children,
}: {
  minHeight: number | string;
  rootMargin?: string;
  deferUntilActive?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const supportsObserver = React.useSyncExternalStore(
    emptySubscribe,
    () => typeof window !== "undefined" && typeof IntersectionObserver !== "undefined",
    () => true
  );
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const [entered, setEntered] = React.useState(false);
  const [active, setActive] = React.useState(!deferUntilActive);

  React.useEffect(() => {
    if (!supportsObserver || !deferUntilActive || active) return;
    let done = false;
    let interacted = false;
    const unlock = () => {
      if (done) return;
      interacted = true;
      // Do not trigger lazy chunk downloads while offline if not yet loaded
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      done = true;
      setActive(true);
    };
    const onOnline = () => {
      if (interacted) unlock();
    };
    const timer = window.setTimeout(unlock, 8500);
    const events = ["pointerdown", "touchstart", "keydown", "scroll", "wheel"] as const;
    for (const evt of events) {
      window.addEventListener(evt, unlock, { once: true, passive: true });
    }
    window.addEventListener("online", onOnline);
    return () => {
      window.clearTimeout(timer);
      for (const evt of events) {
        window.removeEventListener(evt, unlock);
      }
      window.removeEventListener("online", onOnline);
    };
  }, [supportsObserver, deferUntilActive, active]);

  React.useEffect(() => {
    if (!supportsObserver || entered) return;
    const node = hostRef.current;
    if (!node) return;

    let isVisible = false;
    const tryEnter = () => {
      if (!isVisible) return;
      // Avoid triggering lazy Recharts chunk fetch before it is cached when offline
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      setEntered(true);
      observer.disconnect();
      window.removeEventListener("online", tryEnter);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries.some((entry) => entry.isIntersecting);
        if (isVisible) {
          tryEnter();
        }
      },
      { rootMargin }
    );
    observer.observe(node);
    window.addEventListener("online", tryEnter);
    return () => {
      observer.disconnect();
      window.removeEventListener("online", tryEnter);
    };
  }, [supportsObserver, entered, rootMargin]);

  const ready = !supportsObserver || (entered && active);

  return (
    <div ref={hostRef} style={{ minHeight }} className={className}>
      {ready ? (
        children
      ) : (
        <div
          aria-hidden="true"
          style={{ minHeight }}
          className="h-full w-full rounded-2xl bg-muted/45 motion-safe:animate-pulse"
        />
      )}
    </div>
  );
}
