"use client";

import {
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  ReceiptText,
} from "lucide-react";
import type { AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { CategoryIcon } from "@/lib/categories/icons";
import { formatDateInTimezone } from "@/lib/datetime/timezone";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";
import { useI18n } from "@/components/providers/i18n-provider";
import { useChangedHighlight, useMotion } from "@/lib/motion";
import {
  FullWidthFooterLink,
  WidgetCard,
  WidgetError,
  WidgetSkeleton,
} from "@/components/dashboard/shared-card-chrome";
import { cn } from "@/lib/utils";

interface RecentTransactionsCardProps {
  loading: boolean;
  error: boolean;
  transactions: LocalTransaction[];
  categoryMap: Map<string, LocalCategory>;
  timezone: string;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  onRetry: () => void;
  onAddTransaction: () => void;
  onEditTransaction?: (tx: LocalTransaction, triggerEl?: HTMLElement | null) => void;
  activeTransitionTxId?: string | null;
  titleOverride?: string;
  currentUserId?: string;
  memberNameById?: Map<string, string>;
}

export function RecentTransactionsCard({
  loading,
  error,
  transactions,
  categoryMap,
  timezone,
  currency,
  numberFormat,
  locale,
  onRetry,
  onAddTransaction,
  onEditTransaction,
  activeTransitionTxId = null,
  titleOverride,
  currentUserId,
  memberNameById,
}: RecentTransactionsCardProps) {
  const { t } = useI18n();
  const { isFull } = useMotion();
  const bcp47 = LOCALE_LABELS[locale].bcp47;
  const sig = transactions
    .map((tx) => `${tx.id}:${tx.amount}:${tx.updated_at}`)
    .join("|");
  const highlighted = useChangedHighlight(sig, !loading && !error);

  return (
    <WidgetCard
      title={titleOverride ?? t("dashboard.transactionsTitle")}
      highlighted={highlighted}
    >
      {loading ? (
        <WidgetSkeleton rows={3} />
      ) : error ? (
        <WidgetError
          message={t("dashboard.loadErrorBody")}
          retryLabel={t("common.retry")}
          onRetry={onRetry}
        />
      ) : transactions.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-6 text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <ReceiptText className="size-5" aria-hidden="true" />
          </span>
          <p className="mt-3 max-w-xs text-xs text-muted-foreground">
            {t("dashboard.transactionsEmptyBody")}
          </p>
          <button
            type="button"
            onClick={onAddTransaction}
            className="btn-brand-primary mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-xl px-4 text-xs font-semibold"
          >
            {t("dashboard.addTransactionCta")}
          </button>
          <FullWidthFooterLink
            href="/history"
            label={t("dashboard.viewAllTransactions")}
          />
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-between">
          <ul className="divide-y divide-border/70">
            {transactions.map((tx, idx) => {
              const cat = tx.category_id ? categoryMap.get(tx.category_id) : undefined;
              const catLabel = cat
                ? resolveCategoryLabel(cat, locale)
                : t("categories.others");
              const primaryLabel = tx.item?.trim() || catLabel;
              const isIncome = tx.type === "income";
              const isGoalTransfer = tx.type === "goal_transfer";
              const formattedDate = formatDateInTimezone(
                tx.tx_at || `${tx.tx_date}T12:00:00.000Z`,
                timezone,
                bcp47,
                { month: "short", day: "numeric", year: "numeric" }
              );
              const formattedAmt = formatCurrency(String(tx.amount), {
                currency: tx.currency || currency,
                numberFormat,
                locale,
              });
              const signedAmount = isGoalTransfer
                ? formattedAmt
                : `${isIncome ? "+" : "-"}${formattedAmt}`;

              const canEdit = Boolean(
                onEditTransaction && (!currentUserId || tx.user_id === currentUserId)
              );

              return (
                <li
                  key={tx.id}
                  data-tx-row-id={tx.id}
                  style={
                    {
                      ...(isFull && activeTransitionTxId === tx.id
                        ? { viewTransitionName: "mm-tx-expand" }
                        : {}),
                      ...(idx < 8 ? { "--stagger-index": idx } : {}),
                    } as React.CSSProperties
                  }
                  className={cn("py-1.5 first:pt-0 last:pb-0", idx < 8 && "mm-stagger")}
                >
                  <div
                    role={canEdit ? "button" : undefined}
                    tabIndex={canEdit ? 0 : undefined}
                    onClick={
                      canEdit
                        ? (e) => onEditTransaction?.(tx, e.currentTarget)
                        : undefined
                    }
                    onKeyDown={
                      canEdit
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onEditTransaction?.(tx, e.currentTarget);
                            }
                          }
                        : undefined
                    }
                    aria-label={
                      canEdit
                        ? `${t("common.edit")} ${primaryLabel} ${signedAmount}`
                        : undefined
                    }
                    className={cn(
                      "flex min-h-13 items-center justify-between gap-3 rounded-xl px-1.5 py-1 transition-colors",
                      canEdit &&
                        "cursor-pointer hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "flex size-10 shrink-0 items-center justify-center rounded-full",
                          isIncome
                            ? "bg-income-muted text-income"
                            : "bg-muted text-foreground"
                        )}
                      >
                        <CategoryIcon
                          name={cat?.icon ?? "circle-ellipsis"}
                          className="size-4"
                        />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {primaryLabel}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                          <span>{formattedDate}</span>
                          {memberNameById &&
                            currentUserId &&
                            tx.user_id &&
                            tx.user_id !== currentUserId && (
                              <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                                {memberNameById.get(tx.user_id) ??
                                  t("household.memberRole")}
                              </span>
                            )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span
                        className={cn(
                          "inline-flex items-center gap-0.5 font-mono text-xs font-semibold tabular-nums sm:text-sm",
                          isIncome
                            ? "text-income"
                            : isGoalTransfer
                              ? "text-primary"
                              : "text-expense"
                        )}
                      >
                        {isIncome ? (
                          <ArrowUpRight
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        ) : isGoalTransfer ? (
                          <ArrowRightLeft
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <ArrowDownRight
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span>{signedAmount}</span>
                      </span>

                      {isGoalTransfer && (
                        <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                          {t("decisions.goalTransferBadge")}
                        </span>
                      )}

                      {tx.need_want && (
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            tx.need_want === "need"
                              ? "bg-accent text-accent-foreground"
                              : "bg-warning-muted text-warning"
                          )}
                        >
                          {t(`add.${tx.need_want}`)}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          <FullWidthFooterLink
            href="/history"
            label={t("dashboard.viewAllTransactions")}
          />
        </div>
      )}
    </WidgetCard>
  );
}
