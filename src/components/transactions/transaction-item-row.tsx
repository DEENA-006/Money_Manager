"use client";

import * as React from "react";
import {
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  Copy,
  Lock,
  Pencil,
  Repeat,
  Trash2,
} from "lucide-react";
import type { AppLocale } from "@/config/app";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { CategoryIcon } from "@/lib/categories/icons";
import { useI18n } from "@/components/providers/i18n-provider";
import { cn } from "@/lib/utils";

interface TransactionItemRowProps {
  transaction: LocalTransaction;
  category: LocalCategory | undefined;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  showDate?: boolean;
  currentUserId?: string;
  authorLabel?: string | null;
  onEdit: (tx: LocalTransaction) => void;
  onDuplicate: (tx: LocalTransaction) => void;
  onDelete: (tx: LocalTransaction) => void;
}

export function TransactionItemRow({
  transaction,
  category,
  currency,
  numberFormat,
  locale,
  showDate = false,
  currentUserId,
  authorLabel,
  onEdit,
  onDuplicate,
  onDelete,
}: TransactionItemRowProps) {
  const { t } = useI18n();
  const canModify = !currentUserId || transaction.user_id === currentUserId;
  const catLabel = category
    ? resolveCategoryLabel(category, locale)
    : t("categories.others");
  const title = transaction.item || catLabel;
  const formattedAmount = formatCurrency(String(transaction.amount), {
    currency: transaction.currency || currency,
    numberFormat,
    locale,
  });
  const isGoalTransfer = transaction.type === "goal_transfer";

  return (
    <li className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            transaction.type === "income"
              ? "bg-income-muted text-income"
              : "bg-accent text-accent-foreground"
          )}
        >
          <CategoryIcon name={category?.icon} className="size-4" />
        </span>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-sm font-semibold">{title}</p>
            {isGoalTransfer && (
              <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground">
                {t("decisions.goalTransferBadge")}
              </span>
            )}
            {transaction.need_want && (
              <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {t(`add.${transaction.need_want}`)}
              </span>
            )}
            {transaction.is_private && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                <Lock className="size-3" aria-hidden="true" />
                {t("today.privateBadge")}
              </span>
            )}
            {authorLabel && (
              <span className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {authorLabel}
              </span>
            )}
            {transaction.source === "recurring" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground">
                <Repeat className="size-3" aria-hidden="true" />
                {t("today.recurringBadge")}
              </span>
            )}
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {catLabel}
            {showDate ? ` · ${transaction.tx_date}` : ""}
            {transaction.note ? ` · ${transaction.note}` : ""}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 sm:justify-end">
        <span
          className={cn(
            "inline-flex items-center gap-1 font-mono text-sm font-semibold tabular-nums",
            transaction.type === "income"
              ? "text-income"
              : isGoalTransfer
                ? "text-primary"
                : "text-expense"
          )}
        >
          {transaction.type === "income" ? (
            <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
          ) : isGoalTransfer ? (
            <ArrowRightLeft className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ArrowDownRight className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {transaction.type === "income" ? "+" : isGoalTransfer ? "" : "-"}
            {formattedAmount}
          </span>
        </span>

        <div className="flex shrink-0 items-center gap-1">
          {canModify && (
            <button
              type="button"
              aria-label={`${t("common.edit")} ${title}`}
              onClick={() => onEdit(transaction)}
              className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Pencil className="size-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            aria-label={`${t("common.duplicate")} ${title}`}
            onClick={() => onDuplicate(transaction)}
            className="hit-extend flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Copy className="size-4" aria-hidden="true" />
          </button>
          {canModify && (
            <button
              type="button"
              aria-label={`${t("common.delete")} ${title}`}
              onClick={() => onDelete(transaction)}
              className="hit-extend flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-expense hover:bg-expense-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
