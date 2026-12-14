"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { cn } from "@/lib/utils";

export interface ScrollSnapCarouselProps {
  ariaLabel: string;
  items: React.ReactNode[];
  itemLabels?: string[];
  /**
   * Breakpoint above which the horizontal carousel seamlessly switches back to a static grid.
   * Defaults to `"md"`.
   */
  desktopBreakpoint?: "sm" | "md";
  desktopGridClassName?: string;
  slideClassName?: string;
  showNavButtons?: boolean;
  className?: string;
  trackTestId?: string;
}

export function ScrollSnapCarousel({
  ariaLabel,
  items,
  itemLabels,
  desktopBreakpoint = "md",
  desktopGridClassName,
  slideClassName,
  showNavButtons = false,
  className,
  trackTestId,
}: ScrollSnapCarouselProps) {
  const { t } = useI18n();
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [liveStatus, setLiveStatus] = React.useState("");
  const rafRef = React.useRef<number | null>(null);

  const count = items.length;

  const computeClosestIndex = React.useCallback(() => {
    const track = trackRef.current;
    if (!track || count <= 1) return 0;
    const slides = track.children;
    if (slides.length === 0) return 0;
    const trackLeft = track.scrollLeft;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < slides.length; i++) {
      const child = slides[i] as HTMLElement;
      const dist = Math.abs(child.offsetLeft - track.offsetLeft - trackLeft);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, [count]);

  React.useEffect(() => {
    const track = trackRef.current;
    if (!track || count <= 1) return;

    const handleScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const nextIdx = computeClosestIndex();
        setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
      });
    };

    const handleSettle = () => {
      const nextIdx = computeClosestIndex();
      setActiveIndex(nextIdx);
    };

    track.addEventListener("scroll", handleScroll, { passive: true });
    track.addEventListener("scrollend", handleSettle);
    return () => {
      track.removeEventListener("scroll", handleScroll);
      track.removeEventListener("scrollend", handleSettle);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [computeClosestIndex, count]);

  const scrollToSlide = React.useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(count - 1, index));
      const track = trackRef.current;
      if (!track) return;
      const slide = track.children[clamped] as HTMLElement | undefined;
      if (slide) {
        const targetLeft = Math.max(0, slide.offsetLeft - track.offsetLeft);
        if (typeof track.scrollTo === "function") {
          track.scrollTo({ left: targetLeft });
        } else {
          track.scrollLeft = targetLeft;
        }
      }
      setActiveIndex(clamped);
      setLiveStatus(
        t("motion.carouselDotLabel", { current: clamped + 1, total: count })
      );
    },
    [count, t]
  );

  const gridBreak =
    desktopGridClassName ??
    (desktopBreakpoint === "sm"
      ? "sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-4"
      : "md:grid md:grid-cols-2 md:overflow-visible md:pb-0");

  const defaultSlide =
    slideClassName ??
    (desktopBreakpoint === "sm"
      ? "w-[84%] shrink-0 snap-start sm:w-auto"
      : "w-[86%] shrink-0 snap-start md:w-auto");

  const dotsVisibility = desktopBreakpoint === "sm" ? "sm:hidden" : "md:hidden";

  return (
    <section
      aria-roledescription={t("motion.carouselRegionSuffix")}
      aria-label={ariaLabel}
      className={cn("min-w-0 space-y-2", className)}
    >
      <div
        ref={trackRef}
        data-testid={trackTestId}
        tabIndex={0}
        className={cn(
          "mm-snap-track flex min-w-0 gap-3 overflow-x-auto pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          gridBreak
        )}
      >
        {items.map((node, idx) => (
          <div
            key={idx}
            role="group"
            aria-roledescription="slide"
            aria-label={
              itemLabels?.[idx] ??
              t("motion.carouselDotLabel", { current: idx + 1, total: count })
            }
            className={cn("mm-snap-item min-w-0", defaultSlide)}
          >
            {node}
          </div>
        ))}
      </div>

      {count > 1 && (
        <div
          className={cn(
            "flex items-center justify-center gap-1.5 pt-0.5",
            dotsVisibility
          )}
        >
          {showNavButtons && (
            <button
              type="button"
              onClick={() => scrollToSlide(activeIndex - 1)}
              disabled={activeIndex <= 0}
              aria-label={t("motion.carouselPrev")}
              className="flex size-11 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
            </button>
          )}

          <nav aria-label={ariaLabel} className="flex items-center gap-1">
            {items.map((_, idx) => {
              const isCurrent = idx === activeIndex;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => scrollToSlide(idx)}
                  aria-current={isCurrent ? "true" : undefined}
                  aria-label={t("motion.carouselDotLabel", {
                    current: idx + 1,
                    total: count,
                  })}
                  className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "block h-2 rounded-full border transition-all duration-200",
                      isCurrent
                        ? "w-5 border-primary bg-primary"
                        : "w-2 border-border bg-muted-foreground/35"
                    )}
                  />
                </button>
              );
            })}
          </nav>

          {showNavButtons && (
            <button
              type="button"
              onClick={() => scrollToSlide(activeIndex + 1)}
              disabled={activeIndex >= count - 1}
              aria-label={t("motion.carouselNext")}
              className="flex size-11 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {liveStatus}
      </p>
    </section>
  );
}
