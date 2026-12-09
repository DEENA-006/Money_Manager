"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

function SkeletonBlock({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-2xl bg-muted/65 motion-safe:animate-pulse", className)}
    />
  );
}

export function DashboardSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading dashboard"
      className="mx-auto w-full max-w-[1360px] space-y-5 px-3 py-4 sm:px-6 sm:py-6"
    >
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <SkeletonBlock className="h-36 w-full rounded-3xl" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <SkeletonBlock className="h-24 w-full" />
            <SkeletonBlock className="h-24 w-full" />
            <SkeletonBlock className="h-24 w-full" />
            <SkeletonBlock className="h-24 w-full" />
          </div>
          <SkeletonBlock className="h-12 w-full rounded-2xl" />
          <div className="grid gap-4 sm:grid-cols-2">
            <SkeletonBlock className="h-64 w-full rounded-[18px]" />
            <SkeletonBlock className="h-64 w-full rounded-[18px]" />
          </div>
          <SkeletonBlock className="h-56 w-full rounded-[18px]" />
        </div>
        <div className="space-y-4 lg:col-span-4">
          <SkeletonBlock className="h-56 w-full rounded-[18px]" />
          <SkeletonBlock className="h-44 w-full rounded-[18px]" />
          <SkeletonBlock className="h-64 w-full rounded-[18px]" />
        </div>
      </div>
    </div>
  );
}

export function QuickAddSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading quick add"
      className="mx-auto w-full max-w-lg space-y-3 py-1"
    >
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-7 w-28 rounded-xl" />
        <SkeletonBlock className="h-11 w-32 rounded-xl" />
      </div>
      <SkeletonBlock className="h-11 w-full rounded-2xl" />
      <SkeletonBlock className="h-16 w-full rounded-2xl" />
      <div className="flex gap-2">
        <SkeletonBlock className="h-12 flex-1 rounded-xl" />
        <SkeletonBlock className="h-12 flex-1 rounded-xl" />
        <SkeletonBlock className="h-12 flex-1 rounded-xl" />
        <SkeletonBlock className="h-12 flex-1 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <SkeletonBlock className="h-12 w-full rounded-xl" />
        <SkeletonBlock className="h-12 w-full rounded-xl" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <SkeletonBlock className="h-14 w-full rounded-2xl" />
        <SkeletonBlock className="h-14 w-full rounded-2xl" />
        <SkeletonBlock className="h-14 w-full rounded-2xl" />
        <SkeletonBlock className="h-14 w-full rounded-2xl" />
        <SkeletonBlock className="h-14 w-full rounded-2xl" />
        <SkeletonBlock className="h-14 w-full rounded-2xl" />
      </div>
      <SkeletonBlock className="h-12 w-full rounded-2xl" />
    </div>
  );
}

export function TodaySkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading today view" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <SkeletonBlock className="h-7 w-36 rounded-xl" />
          <SkeletonBlock className="h-4 w-24 rounded-lg" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-11 w-28 rounded-2xl" />
          <SkeletonBlock className="h-11 w-28 rounded-2xl" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        <SkeletonBlock className="h-20 w-full rounded-2xl" />
        <SkeletonBlock className="h-20 w-full rounded-2xl" />
        <SkeletonBlock className="h-20 w-full rounded-2xl" />
      </div>
      <div className="space-y-2 rounded-3xl border border-border bg-card p-3">
        <SkeletonBlock className="h-16 w-full rounded-2xl" />
        <SkeletonBlock className="h-16 w-full rounded-2xl" />
        <SkeletonBlock className="h-16 w-full rounded-2xl" />
        <SkeletonBlock className="h-16 w-full rounded-2xl" />
      </div>
    </div>
  );
}

export function HistorySkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <div aria-busy="true" aria-label="Loading history" className="space-y-3">
      {!compact && (
        <>
          <div className="flex items-center justify-between gap-3">
            <SkeletonBlock className="h-7 w-40 rounded-xl" />
            <SkeletonBlock className="h-11 w-28 rounded-2xl" />
          </div>
          <SkeletonBlock className="h-12 w-full rounded-2xl" />
        </>
      )}
      <div className="space-y-2.5 rounded-3xl border border-border bg-card p-3">
        <SkeletonBlock className="h-16 w-full rounded-2xl" />
        <SkeletonBlock className="h-16 w-full rounded-2xl" />
        <SkeletonBlock className="h-16 w-full rounded-2xl" />
        {!compact && <SkeletonBlock className="h-16 w-full rounded-2xl" />}
      </div>
    </div>
  );
}

export function AnalyticsSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading analytics"
      className="mx-auto w-full max-w-[1360px] space-y-5 px-3 py-4 sm:px-6 sm:py-6"
    >
      <div className="space-y-2">
        <SkeletonBlock className="h-8 w-44 rounded-xl" />
        <SkeletonBlock className="h-4 w-72 max-w-full rounded-lg" />
      </div>
      <SkeletonBlock className="h-14 w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="col-span-2 h-24 w-full rounded-2xl lg:col-span-1" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <SkeletonBlock className="h-72 w-full rounded-[18px]" />
        <SkeletonBlock className="h-72 w-full rounded-[18px]" />
        <SkeletonBlock className="h-72 w-full rounded-[18px]" />
        <SkeletonBlock className="h-72 w-full rounded-[18px]" />
      </div>
    </div>
  );
}

export function ReportsSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading reports"
      className="mx-auto w-full max-w-[1360px] space-y-5 px-3 py-4 sm:px-6 sm:py-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <SkeletonBlock className="h-8 w-48 rounded-xl" />
          <SkeletonBlock className="h-4 w-64 max-w-full rounded-lg" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-11 w-24 rounded-xl" />
          <SkeletonBlock className="h-11 w-24 rounded-xl" />
          <SkeletonBlock className="h-11 w-28 rounded-xl" />
        </div>
      </div>
      <SkeletonBlock className="h-14 w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <SkeletonBlock className="h-80 w-full rounded-[18px]" />
        <SkeletonBlock className="h-80 w-full rounded-[18px]" />
      </div>
    </div>
  );
}

export function BudgetSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading budgets" className="space-y-5">
      <div className="space-y-2">
        <SkeletonBlock className="h-8 w-40 rounded-xl" />
        <SkeletonBlock className="h-4 w-64 max-w-full rounded-lg" />
      </div>
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-12">
        <SkeletonBlock className="h-80 w-full rounded-[18px] lg:col-span-5" />
        <SkeletonBlock className="h-80 w-full rounded-[18px] lg:col-span-7" />
      </div>
    </div>
  );
}

export function GoalsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading goals" className="space-y-5">
      <div className="space-y-2">
        <SkeletonBlock className="h-8 w-36 rounded-xl" />
        <SkeletonBlock className="h-4 w-64 max-w-full rounded-lg" />
      </div>
      <SkeletonBlock className="h-28 w-full rounded-[18px]" />
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-12">
        <SkeletonBlock className="h-80 w-full rounded-[18px] lg:col-span-5" />
        <SkeletonBlock className="h-80 w-full rounded-[18px] lg:col-span-7" />
      </div>
    </div>
  );
}

export function DuesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading loans and dues" className="space-y-5">
      <div className="space-y-2">
        <SkeletonBlock className="h-8 w-44 rounded-xl" />
        <SkeletonBlock className="h-4 w-64 max-w-full rounded-lg" />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <SkeletonBlock className="h-80 w-full rounded-[18px]" />
        <SkeletonBlock className="h-80 w-full rounded-[18px]" />
      </div>
    </div>
  );
}

export function CalendarSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading calendar" className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <SkeletonBlock className="h-8 w-44 rounded-xl" />
        <div className="flex gap-2">
          <SkeletonBlock className="h-11 w-11 rounded-xl" />
          <SkeletonBlock className="h-11 w-28 rounded-xl" />
          <SkeletonBlock className="h-11 w-11 rounded-xl" />
        </div>
      </div>
      <div className="grid grid-cols-7 gap-2 rounded-3xl border border-border bg-card p-4">
        {Array.from({ length: 35 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-14 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

export function RecurringSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading recurring entries"
      className="space-y-2.5"
    >
      <SkeletonBlock className="h-18 w-full rounded-2xl" />
      <SkeletonBlock className="h-18 w-full rounded-2xl" />
      <SkeletonBlock className="h-18 w-full rounded-2xl" />
    </div>
  );
}

export function SettingsCategoriesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading categories" className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-4">
        <SkeletonBlock className="h-11 w-full rounded-xl" />
        <SkeletonBlock className="h-11 w-full rounded-xl" />
        <SkeletonBlock className="h-11 w-full rounded-xl" />
        <SkeletonBlock className="h-11 w-full rounded-xl" />
      </div>
      <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
        <SkeletonBlock className="h-12 w-full rounded-xl" />
        <SkeletonBlock className="h-12 w-full rounded-xl" />
        <SkeletonBlock className="h-12 w-full rounded-xl" />
      </div>
    </div>
  );
}
