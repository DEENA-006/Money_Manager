"use client";

import * as React from "react";
import { Sparkles, Trophy, X } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { useMotion, type MilestoneEvent } from "@/lib/motion";
import { cn } from "@/lib/utils";

const CONFETTI_PIECES = [
  { x: "-52px", y: "-38px", rot: "-45deg", delay: "0ms", color: "var(--gold)" },
  { x: "-26px", y: "-46px", rot: "28deg", delay: "40ms", color: "var(--primary)" },
  { x: "0px", y: "-52px", rot: "-15deg", delay: "20ms", color: "var(--income)" },
  { x: "28px", y: "-44px", rot: "52deg", delay: "60ms", color: "var(--gold)" },
  { x: "54px", y: "-34px", rot: "75deg", delay: "30ms", color: "var(--primary)" },
  { x: "-42px", y: "-14px", rot: "-70deg", delay: "80ms", color: "var(--income)" },
  { x: "42px", y: "-12px", rot: "64deg", delay: "70ms", color: "var(--gold)" },
  { x: "-14px", y: "-28px", rot: "22deg", delay: "50ms", color: "var(--chart-2)" },
  { x: "18px", y: "-26px", rot: "-32deg", delay: "90ms", color: "var(--chart-1)" },
  { x: "-32px", y: "10px", rot: "-18deg", delay: "100ms", color: "var(--gold)" },
  { x: "32px", y: "12px", rot: "25deg", delay: "110ms", color: "var(--primary)" },
  { x: "0px", y: "16px", rot: "42deg", delay: "120ms", color: "var(--income)" },
] as const;

export function MilestoneCelebration({
  milestone,
  onDismiss,
}: {
  milestone: MilestoneEvent | null;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const { isFull, isReduced } = useMotion();
  const [burstActive, setBurstActive] = React.useState(Boolean(milestone));

  React.useEffect(() => {
    if (!milestone) return;
    const startTimer = window.setTimeout(() => setBurstActive(true), 0);
    const endTimer = window.setTimeout(() => setBurstActive(false), 1100);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(endTimer);
    };
  }, [milestone]);

  if (!milestone) return null;

  let message = "";
  if (milestone.kind === "goal_reached") {
    message = t("motion.celebrateGoalReached", { name: milestone.name });
  } else if (milestone.kind === "savings_target") {
    message = t("motion.celebrateSavingsTarget", { month: milestone.monthKey });
  } else if (milestone.kind === "streak") {
    message = t("motion.celebrateStreak", { days: milestone.days });
  } else if (milestone.kind === "under_budget") {
    message = t("motion.celebrateUnderBudget", { month: milestone.monthKey });
  } else {
    message = t("motion.celebrateImportSuccess", { count: milestone.count });
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="milestone-celebration"
      data-milestone-kind={milestone.kind}
      className={cn(
        "relative overflow-visible rounded-2xl border border-primary/40 bg-accent px-4 py-3 text-xs font-medium text-accent-foreground shadow-sm",
        isFull && "animate-coin-drop",
        isReduced && "mm-reduced-crossfade"
      )}
    >
      {isFull && burstActive && (
        <div
          aria-hidden="true"
          data-testid="milestone-confetti-burst"
          className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
        >
          {CONFETTI_PIECES.map((p, idx) => (
            <span
              key={idx}
              style={
                {
                  "--cx": p.x,
                  "--cy": p.y,
                  "--crot": p.rot,
                  animationDelay: p.delay,
                  backgroundColor: p.color,
                } as React.CSSProperties
              }
              className="mm-confetti-piece absolute block size-2 rounded-xs"
            />
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            {milestone.kind === "goal_reached" || milestone.kind === "streak" ? (
              <Trophy className="size-4" aria-hidden="true" />
            ) : (
              <Sparkles className="size-4" aria-hidden="true" />
            )}
          </span>
          <p className="min-w-0 font-semibold text-foreground">{message}</p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("motion.celebrationDismiss")}
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
