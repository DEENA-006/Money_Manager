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
  staggerIndex?: number;
  currentUserId?: string;
  authorLabel?: string | null;
  sharedTransitionActive?: boolean;
  onEdit: (tx: LocalTransaction, triggerEl?: HTMLElement | null) => void;
  onDuplicate: (tx: LocalTransaction) => void;
  onDelete: (tx: LocalTransaction) => void;
}

export const TransactionItemRow = React.memo(function TransactionItemRow({
  transaction,
  category,
  currency,
  numberFormat,
  locale,
  showDate = false,
  staggerIndex,
  currentUserId,
  authorLabel,
  sharedTransitionActive = false,
  onEdit,
  onDuplicate,
  onDelete,
}: TransactionItemRowProps) {
  const { t } = useI18n();
  const rowRef = React.useRef<HTMLLIElement | null>(null);
  const [swipeX, setSwipeX] = React.useState(0);
  const swipeStateRef = React.useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    baseOffset: number;
    swiping: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    baseOffset: 0,
    swiping: false,
  });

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

  const handleRowPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const isMotionOff =
      typeof document !== "undefined" &&
      document.documentElement.getAttribute("data-motion") === "off";
    if (!canModify || isMotionOff) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select")) return;
    swipeStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseOffset: swipeX,
      swiping: false,
    };
  };

  const handleRowPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = swipeStateRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;
    if (!s.swiping) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        s.active = false;
        return;
      }
      if (Math.abs(dx) < 12) return;
      s.swiping = true;
    }
    const nextOffset = Math.max(-112, Math.min(0, s.baseOffset + dx));
    setSwipeX(Math.round(nextOffset));
  };

  const handleRowPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = swipeStateRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    const swiping = s.swiping;
    s.active = false;
    s.swiping = false;
    s.pointerId = null;
    if (!swiping) return;
    setSwipeX((prev) => (prev <= -44 ? -112 : 0));
  };

  const shouldStagger = typeof staggerIndex === "number" && staggerIndex < 8;

  return (
    <li
      ref={rowRef}
      data-tx-row-id={transaction.id}
      style={
        {
          ...(sharedTransitionActive ? { viewTransitionName: "mm-tx-expand" } : {}),
          ...(shouldStagger ? { "--stagger-index": staggerIndex } : {}),
        } as React.CSSProperties
      }
      className={cn("group relative overflow-hidden", shouldStagger && "mm-stagger")}
    >
      {canModify && swipeX !== 0 && (
        <div
          aria-hidden={swipeX === 0}
          className="absolute inset-y-0 right-0 flex w-28 items-stretch sm:hidden"
        >
          <button
            type="button"
            tabIndex={swipeX === 0 ? -1 : 0}
            aria-label={`${t("common.edit")} ${title}`}
            onClick={(e) => {
              setSwipeX(0);
              onEdit(transaction, e.currentTarget);
            }}
            className="flex flex-1 cursor-pointer items-center justify-center bg-accent text-xs font-semibold text-accent-foreground"
          >
            {t("common.edit")}
          </button>
          <button
            type="button"
            tabIndex={swipeX === 0 ? -1 : 0}
            aria-label={`${t("common.delete")} ${title}`}
            onClick={() => {
              setSwipeX(0);
              onDelete(transaction);
            }}
            className="flex flex-1 cursor-pointer items-center justify-center bg-expense text-xs font-semibold text-white"
          >
            {t("common.delete")}
          </button>
        </div>
      )}

      <div
        onPointerDown={handleRowPointerDown}
        onPointerMove={handleRowPointerMove}
        onPointerUp={handleRowPointerEnd}
        onPointerCancel={handleRowPointerEnd}
        onClick={(e) => {
          if (!canModify) return;
          if (swipeX !== 0) {
            setSwipeX(0);
            return;
          }
          const target = e.target as HTMLElement | null;
          if (target?.closest("button, a, input, select")) return;
          onEdit(transaction, rowRef.current);
        }}
        style={{
          touchAction: "pan-y",
          transform: swipeX !== 0 ? `translate3d(${swipeX}px, 0, 0)` : undefined,
        }}
        className={cn(
          "relative z-10 flex flex-col gap-2.5 bg-card p-3.5 transition-[transform,colors] duration-150 sm:flex-row sm:items-center sm:justify-between",
          canModify && "cursor-pointer hover:bg-muted/30"
        )}
      >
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

          <div className="mm-row-peek flex shrink-0 items-center gap-1">
            {canModify && (
              <button
                type="button"
                aria-label={`${t("common.edit")} ${title}`}
                onClick={(e) => onEdit(transaction, e.currentTarget)}
                className="hit-extend flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
      </div>
    </li>
  );
});
