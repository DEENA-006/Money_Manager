"use client";

import * as React from "react";
import { Eye, EyeOff, Pencil, Plus, Trash2, Check, X } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import type { LocalCategory } from "@/lib/offline/db";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { AVAILABLE_ICON_KEYS, CategoryIcon } from "@/lib/categories/icons";

interface CategoryManagerProps {
  categories: LocalCategory[];
  onCategoriesChange: (next: LocalCategory[]) => void;
}

export function CategoryManager({
  categories,
  onCategoriesChange,
}: CategoryManagerProps) {
  const { locale, t } = useI18n();
  const [newName, setNewName] = React.useState("");
  const [newType, setNewType] = React.useState<"expense" | "income">("expense");
  const [newIcon, setNewIcon] = React.useState("tag");
  const [busy, setBusy] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editingName, setEditingName] = React.useState("");

  const [deletingCat, setDeletingCat] = React.useState<LocalCategory | null>(null);
  const [replacementId, setReplacementId] = React.useState<string>("");

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setErrorMsg(t("validation.required"));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          icon: newIcon,
          type: newType,
        }),
      });
      if (!res.ok) {
        setErrorMsg(t("settings.saveError"));
        return;
      }
      const data = (await res.json()) as { category: LocalCategory };
      onCategoriesChange([...categories, data.category]);
      setNewName("");
    } catch {
      setErrorMsg(t("settings.saveError"));
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSave = async (cat: LocalCategory) => {
    if (!editingName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/categories/${cat.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editingName.trim() }),
      });
      if (!res.ok) {
        setErrorMsg(t("settings.saveError"));
        return;
      }
      const data = (await res.json()) as { category: LocalCategory };
      onCategoriesChange(categories.map((c) => (c.id === cat.id ? data.category : c)));
      setEditingId(null);
    } catch {
      setErrorMsg(t("settings.saveError"));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleHidden = async (cat: LocalCategory) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/categories/${cat.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_hidden: !cat.is_hidden }),
      });
      if (!res.ok) {
        setErrorMsg(t("settings.saveError"));
        return;
      }
      const data = (await res.json()) as { category: LocalCategory };
      onCategoriesChange(categories.map((c) => (c.id === cat.id ? data.category : c)));
    } catch {
      setErrorMsg(t("settings.saveError"));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingCat) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/categories/${deletingCat.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          replacement_category_id: replacementId || null,
        }),
      });
      if (!res.ok) {
        setErrorMsg(t("settings.deleteError"));
        return;
      }
      onCategoriesChange(categories.filter((c) => c.id !== deletingCat.id));
      setDeletingCat(null);
      setReplacementId("");
    } catch {
      setErrorMsg(t("settings.deleteError"));
    } finally {
      setBusy(false);
    }
  };

  const compatibleReplacements = deletingCat
    ? categories.filter((c) => c.id !== deletingCat.id && c.type === deletingCat.type)
    : [];

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleAdd}
        className="grid min-w-0 gap-3 rounded-2xl border border-border bg-muted/30 p-3.5 sm:grid-cols-4"
      >
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor="new-category-name" className="mb-1 block text-xs font-medium">
            {t("settings.categoryNameLabel")}
          </label>
          <input
            id="new-category-name"
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t("settings.categoryNameLabel")}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="min-w-0">
          <label htmlFor="new-category-type" className="mb-1 block text-xs font-medium">
            {t("settings.categoryTypeLabel")}
          </label>
          <select
            id="new-category-type"
            value={newType}
            onChange={(e) => setNewType(e.target.value as "expense" | "income")}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="expense">{t("add.expense")}</option>
            <option value="income">{t("add.income")}</option>
          </select>
        </div>

        <div className="min-w-0">
          <label htmlFor="new-category-icon" className="mb-1 block text-xs font-medium">
            {t("settings.categoryIconLabel")}
          </label>
          <select
            id="new-category-icon"
            value={newIcon}
            onChange={(e) => setNewIcon(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {AVAILABLE_ICON_KEYS.map((iconKey) => (
              <option key={iconKey} value={iconKey}>
                {iconKey}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="btn-brand-primary inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60 sm:col-span-4 sm:justify-self-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>{t("settings.addCategory")}</span>
        </button>
      </form>

      {errorMsg && (
        <p
          role="alert"
          className="rounded-xl bg-expense-muted px-3 py-2 text-xs font-medium text-expense"
        >
          {errorMsg}
        </p>
      )}

      {deletingCat && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-cat-title"
          className="space-y-3 rounded-2xl border border-destructive/40 bg-expense-muted/50 p-4"
        >
          <h3 id="delete-cat-title" className="text-sm font-semibold">
            {t("settings.deleteCategoryTitle")}:{" "}
            {resolveCategoryLabel(deletingCat, locale)}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("settings.reassignPrompt")}
          </p>
          <select
            value={replacementId}
            onChange={(e) => setReplacementId(e.target.value)}
            aria-label={t("settings.reassignPrompt")}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">{t("settings.noReplacement")}</option>
            {compatibleReplacements.map((c) => (
              <option key={c.id} value={c.id}>
                {resolveCategoryLabel(c, locale)}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirmDelete()}
              className="min-h-11 cursor-pointer rounded-xl bg-destructive px-4 text-xs font-semibold text-destructive-foreground hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("settings.confirmDelete")}
            </button>
            <button
              type="button"
              onClick={() => {
                setDeletingCat(null);
                setReplacementId("");
              }}
              className="min-h-11 cursor-pointer rounded-xl border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}

      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {categories.map((cat) => {
          const isEditing = editingId === cat.id;
          const label = resolveCategoryLabel(cat, locale);
          return (
            <li
              key={cat.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <CategoryIcon name={cat.icon} className="size-4" />
                </span>
                {isEditing ? (
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    aria-label={t("settings.categoryNameLabel")}
                    className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                ) : (
                  <div className="min-w-0">
                    <p
                      className={`truncate text-sm font-medium ${
                        cat.is_hidden
                          ? "text-muted-foreground line-through"
                          : "text-foreground"
                      }`}
                    >
                      {label}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {cat.type === "income" ? t("add.income") : t("add.expense")}
                      {cat.is_hidden ? ` · ${t("settings.hiddenBadge")}` : ""}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {isEditing ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={t("common.save")}
                      onClick={() => void handleRenameSave(cat)}
                      className="btn-brand-primary flex size-11 cursor-pointer items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Check className="size-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={t("common.cancel")}
                      onClick={() => setEditingId(null)}
                      className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      aria-label={`${t("settings.rename")} ${label}`}
                      onClick={() => {
                        setEditingId(cat.id);
                        setEditingName(label);
                      }}
                      className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`${
                        cat.is_hidden ? t("settings.show") : t("settings.hide")
                      } ${label}`}
                      onClick={() => void handleToggleHidden(cat)}
                      className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {cat.is_hidden ? (
                        <Eye className="size-4" aria-hidden="true" />
                      ) : (
                        <EyeOff className="size-4" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`${t("common.delete")} ${label}`}
                      onClick={() => {
                        setDeletingCat(cat);
                        const firstCompat = categories.find(
                          (c) => c.id !== cat.id && c.type === cat.type
                        );
                        setReplacementId(firstCompat?.id ?? "");
                      }}
                      className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-expense hover:bg-expense-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
