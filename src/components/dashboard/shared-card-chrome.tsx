"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Minus,
  RotateCcw,
} from "lucide-react";
import type { MonthOverMonthChange } from "@/lib/dashboard/aggregations";
import { cn } from "@/lib/utils";

export function WidgetCard({
  title,
  subtitle,
  headerRight,
  highlighted = false,
  className,
  children,
}: {
  title: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  highlighted?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      data-changed={highlighted ? "true" : "false"}
      className={cn(
        "card-soft-surface mm-change-glow flex h-full w-full min-w-0 flex-col justify-between rounded-[18px] bg-card p-5 text-card-foreground sm:p-6",
        className
      )}
    >
      <div className="mb-3 flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-sm font-semibold leading-snug text-foreground sm:text-[15px]">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 break-words text-xs leading-snug text-muted-foreground">
              {subtitle}
            </p>
          )}
        </div>
        {headerRight}
      </div>
      {children}
    </section>
  );
}

export function WidgetSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy="true" className="space-y-3 py-2">
      <div className="h-7 w-2/5 rounded-xl bg-muted/75 motion-safe:animate-pulse" />
      <div className="h-24 w-full rounded-2xl bg-muted/65 motion-safe:animate-pulse" />
      {rows > 2 && (
        <div className="h-10 w-full rounded-xl bg-muted/55 motion-safe:animate-pulse" />
      )}
      {rows > 3 && (
        <div className="h-10 w-4/5 rounded-xl bg-muted/50 motion-safe:animate-pulse" />
      )}
    </div>
  );
}

export function WidgetError({
  message,
  retryLabel,
  onRetry,
}: {
  message: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-destructive/30 bg-expense-muted px-4 py-6 text-center text-xs text-expense"
    >
      <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
      <p className="font-medium">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="btn-brand-primary inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <RotateCcw className="size-3.5" aria-hidden="true" />
        <span>{retryLabel}</span>
      </button>
    </div>
  );
}

export function TrendBadge({
  change,
  screenReaderLabel,
}: {
  change: MonthOverMonthChange;
  screenReaderLabel?: string;
}) {
  if (change.direction === "none") {
    return (
      <span
        aria-label={screenReaderLabel}
        className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 font-mono text-xs font-semibold text-muted-foreground"
      >
        <Minus className="size-3" aria-hidden="true" />
        <span>{change.label}</span>
      </span>
    );
  }

  const isUp = change.direction === "up";
  const isDown = change.direction === "down";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums",
        isUp
          ? "bg-income-muted text-income"
          : isDown
            ? "bg-expense-muted text-expense"
            : "bg-muted text-muted-foreground"
      )}
    >
      {isUp ? (
        <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
      ) : isDown ? (
        <ArrowDownRight className="size-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Minus className="size-3 shrink-0" aria-hidden="true" />
      )}
      <span>{change.label}</span>
    </span>
  );
}

export function FullWidthFooterLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="mt-4 flex min-h-11 w-full items-center justify-between rounded-xl bg-accent px-4 text-xs font-semibold text-accent-foreground transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span>{label}</span>
      <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}
