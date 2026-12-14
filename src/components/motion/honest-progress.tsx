"use client";

import * as React from "react";
import { CheckCircle2, Clock } from "lucide-react";
import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface ProgressStepItem {
  id: string;
  label: string;
  status: "pending" | "active" | "done";
}

export function HonestProgressBar({
  title,
  steps,
  percent,
  compact = false,
  className,
}: {
  title: string;
  steps: ProgressStepItem[];
  percent: number;
  compact?: boolean;
  className?: string;
}) {
  const { isOff, isReduced } = useMotion();
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const activeStep = steps.find((s) => s.status === "active");

  return (
    <div
      role="region"
      aria-label={title}
      aria-busy={clamped < 100}
      data-testid="honest-progress-bar"
      className={cn(
        "card-soft-surface rounded-2xl border border-primary/30 bg-card p-3.5 text-xs",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">{title}</span>
        <span className="font-mono text-[11px] font-bold text-primary tabular-nums">
          {clamped}%
        </span>
      </div>

      <progress value={clamped} max={100} className="sr-only">
        {clamped}%
      </progress>

      <div
        aria-hidden="true"
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          style={{
            transform: `scaleX(${clamped / 100})`,
            transitionDuration: isOff ? "0ms" : isReduced ? "120ms" : "220ms",
          }}
          className="h-full w-full origin-left rounded-full bg-primary transition-transform ease-out"
        />
      </div>

      {!compact && (
        <ul className="mt-2.5 grid gap-1 sm:grid-cols-3">
          {steps.map((step) => (
            <li
              key={step.id}
              data-step-status={step.status}
              className={cn(
                "flex items-center gap-1.5 text-[11px]",
                step.status === "done"
                  ? "font-semibold text-income"
                  : step.status === "active"
                    ? "font-semibold text-primary"
                    : "text-muted-foreground"
              )}
            >
              {step.status === "done" ? (
                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Clock
                  className={cn(
                    "size-3.5 shrink-0",
                    step.status === "active" && !isOff && !isReduced && "animate-pulse"
                  )}
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{step.label}</span>
            </li>
          ))}
        </ul>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {activeStep
          ? `${title}: ${activeStep.label} (${clamped}%)`
          : `${title}: ${clamped}%`}
      </p>
    </div>
  );
}
