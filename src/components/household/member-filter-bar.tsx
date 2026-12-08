"use client";

import * as React from "react";
import { Users } from "lucide-react";
import type { MemberFilterValue } from "@/lib/dashboard/aggregations";
import type { HouseholdMemberSummary } from "@/lib/household/context";
import { useI18n } from "@/components/providers/i18n-provider";
import { cn } from "@/lib/utils";

export function MemberFilterBar({
  members,
  currentUserId,
  value,
  onChange,
}: {
  members: HouseholdMemberSummary[];
  currentUserId: string;
  value: MemberFilterValue;
  onChange: (next: MemberFilterValue) => void;
}) {
  const { t } = useI18n();

  if (members.length <= 1) {
    return null;
  }

  const others = members.filter((m) => m.user_id !== currentUserId);

  return (
    <div
      role="group"
      aria-label={t("household.memberFilterLabel")}
      className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-border bg-card px-2.5 py-2"
    >
      <span className="inline-flex items-center gap-1 px-1.5 text-xs font-medium text-muted-foreground">
        <Users className="size-3.5 text-primary" aria-hidden="true" />
        <span>{t("household.memberFilterPrefix")}</span>
      </span>

      <button
        type="button"
        aria-pressed={value === "all"}
        onClick={() => onChange("all")}
        className={cn(
          "min-h-9 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          value === "all"
            ? "bg-primary text-primary-foreground"
            : "bg-muted/60 text-muted-foreground hover:text-foreground"
        )}
      >
        {t("household.filterAll")}
      </button>

      <button
        type="button"
        aria-pressed={value === "me"}
        onClick={() => onChange("me")}
        className={cn(
          "min-h-9 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          value === "me"
            ? "bg-primary text-primary-foreground"
            : "bg-muted/60 text-muted-foreground hover:text-foreground"
        )}
      >
        {t("household.filterMe")}
      </button>

      {others.map((m) => {
        const label =
          m.display_name || m.email?.split("@")[0] || t("household.memberRole");
        const selected = value === m.user_id;
        return (
          <button
            key={m.user_id}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(m.user_id)}
            className={cn(
              "max-w-[9rem] truncate min-h-9 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "bg-primary text-primary-foreground"
                : "bg-muted/60 text-muted-foreground hover:text-foreground"
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
