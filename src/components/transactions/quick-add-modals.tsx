"use client";

import * as React from "react";
import { AlertTriangle, X } from "lucide-react";
import type { AppLocale } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { CategoryIcon } from "@/lib/categories/icons";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type { LocalCategory } from "@/lib/offline/db";
import { useI18n } from "@/components/providers/i18n-provider";
import { cn } from "@/lib/utils";

export function QuickAddModals({
  showMoreCategories,
  rankedCategories,
  activeCategory,
  onSelectCategory,
  onCloseMoreCategories,
  duplicatePrompt,
  saving,
  onConfirmDuplicate,
  onCloseDuplicate,
  showShortcutModal,
  onCloseShortcutModal,
  onCreateShortcut,
  shortcutType,
  onChangeShortcutType,
  shortcutName,
  onChangeShortcutName,
  shortcutAmount,
  onChangeShortcutAmount,
  shortcutCategoryId,
  onChangeShortcutCategoryId,
  categories,
  shortcutError,
  currency,
  numberFormat,
  locale,
}: {
  showMoreCategories: boolean;
  rankedCategories: LocalCategory[];
  activeCategory: LocalCategory | null;
  onSelectCategory: (id: string) => void;
  onCloseMoreCategories: () => void;
  duplicatePrompt: { date: string; amount: string; item: string | null } | null;
  saving: boolean;
  onConfirmDuplicate: () => void;
  onCloseDuplicate: () => void;
  showShortcutModal: boolean;
  onCloseShortcutModal: () => void;
  onCreateShortcut: (e: React.FormEvent) => void;
  shortcutType: "expense" | "income";
  onChangeShortcutType: (next: "expense" | "income") => void;
  shortcutName: string;
  onChangeShortcutName: (next: string) => void;
  shortcutAmount: string;
  onChangeShortcutAmount: (next: string) => void;
  shortcutCategoryId: string | null;
  onChangeShortcutCategoryId: (next: string | null) => void;
  categories: LocalCategory[];
  shortcutError: string | null;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
}) {
  const { t } = useI18n();

  return (
    <>
      {/* All Categories Bottom Sheet ("More" tile) */}
      {showMoreCategories && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="more-cats-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseMoreCategories();
          }}
        >
          <div className="card-gold-surface mm-overlay-enter max-h-[80dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-3xl bg-card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 id="more-cats-title" className="font-display text-base font-bold">
                {t("add.allCategoriesTitle")}
              </h2>
              <button
                type="button"
                aria-label={t("common.cancel")}
                onClick={onCloseMoreCategories}
                className="hit-extend flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border hover:bg-muted"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {rankedCategories.map((cat) => {
                const selected = activeCategory?.id === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      onSelectCategory(cat.id);
                      onCloseMoreCategories();
                    }}
                    className={cn(
                      "relative flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-2 text-center",
                      selected
                        ? "border-primary bg-accent text-accent-foreground ring-2 ring-primary"
                        : "border-border bg-background text-foreground hover:bg-muted"
                    )}
                  >
                    <CategoryIcon name={cat.icon} className="size-4 text-primary" />
                    <span className="max-w-full truncate text-[11px] font-medium">
                      {resolveCategoryLabel(cat, locale)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Duplicate Confirmation Bottom Sheet */}
      {duplicatePrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dup-sheet-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseDuplicate();
          }}
        >
          <div className="card-gold-surface mm-overlay-enter w-full max-w-md space-y-4 rounded-3xl bg-card p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-warning-muted text-warning">
                <AlertTriangle className="size-5" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <h2 id="dup-sheet-title" className="text-base font-semibold">
                  {t("add.duplicateTitle")}
                </h2>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t("add.duplicateBody", {
                    date: duplicatePrompt.date,
                    amount: formatCurrency(duplicatePrompt.amount, {
                      currency,
                      numberFormat,
                      locale,
                    }),
                  })}
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={onConfirmDuplicate}
                className="btn-brand-primary min-h-11 flex-1 cursor-pointer rounded-xl text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("add.addAnyway")}
              </button>
              <button
                type="button"
                onClick={onCloseDuplicate}
                className="min-h-11 cursor-pointer rounded-xl border border-border bg-background px-4 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("common.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Shortcut Bottom Sheet */}
      {showShortcutModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-shortcut-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseShortcutModal();
          }}
        >
          <form
            onSubmit={onCreateShortcut}
            className="card-gold-surface mm-overlay-enter w-full max-w-md space-y-3 rounded-3xl bg-card p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="new-shortcut-title" className="font-display text-base font-bold">
                {t("add.addShortcut")}
              </h2>
              <button
                type="button"
                aria-label={t("common.cancel")}
                onClick={onCloseShortcutModal}
                className="hit-extend flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border hover:bg-muted"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(["expense", "income"] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onChangeShortcutType(opt)}
                  className={cn(
                    "min-h-11 cursor-pointer rounded-xl text-xs font-semibold",
                    shortcutType === opt
                      ? opt === "income"
                        ? "bg-income-muted text-income"
                        : "bg-expense-muted text-expense"
                      : "border border-border bg-background text-muted-foreground"
                  )}
                >
                  {t(`add.${opt}`)}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={shortcutName}
              onChange={(e) => onChangeShortcutName(e.target.value)}
              placeholder={t("add.shortcutName")}
              aria-label={t("add.shortcutName")}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <input
              type="text"
              inputMode="decimal"
              value={shortcutAmount}
              onChange={(e) => onChangeShortcutAmount(e.target.value)}
              placeholder={t("add.amountLabel")}
              aria-label={t("add.amountLabel")}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <select
              value={shortcutCategoryId ?? ""}
              onChange={(e) => onChangeShortcutCategoryId(e.target.value || null)}
              aria-label={t("add.categoryLabel")}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {categories
                .filter((c) => !c.is_hidden && c.type === shortcutType)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {resolveCategoryLabel(c, locale)}
                  </option>
                ))}
            </select>

            {shortcutError && (
              <p role="alert" className="text-xs font-medium text-expense">
                {shortcutError}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="submit"
                className="btn-brand-primary min-h-11 flex-1 cursor-pointer rounded-xl text-xs font-bold"
              >
                {t("common.save")}
              </button>
              <button
                type="button"
                onClick={onCloseShortcutModal}
                className="min-h-11 cursor-pointer rounded-xl border border-border px-4 text-xs font-medium"
              >
                {t("common.cancel")}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
