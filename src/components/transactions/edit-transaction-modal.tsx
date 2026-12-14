"use client";

import * as React from "react";
import { FileText, LoaderCircle, Paperclip, Trash2, X } from "lucide-react";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { prepareReceiptFileForUpload } from "@/lib/receipts/client-compress";
import { MAX_RECEIPT_FILES } from "@/lib/validation/phase5";
import { positiveMoneySchema, isoDateSchema } from "@/lib/validation/phase1";
import { computeOriginFromRect, useMotion, useSheetGesture } from "@/lib/motion";
import { useI18n } from "@/components/providers/i18n-provider";

interface ReceiptListItem {
  id: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  signedUrl: string | null;
}

interface EditTransactionModalProps {
  transaction: LocalTransaction;
  categories: LocalCategory[];
  hasHousehold: boolean;
  originRect?: { left: number; top: number; width: number; height: number } | null;
  triggerRef?: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  onSave: (
    tx: LocalTransaction,
    patch: Partial<
      Pick<
        LocalTransaction,
        | "type"
        | "amount"
        | "category_id"
        | "item"
        | "note"
        | "tx_date"
        | "need_want"
        | "is_private"
      >
    >
  ) => Promise<void>;
}

export function EditTransactionModal({
  transaction,
  categories,
  hasHousehold,
  originRect,
  triggerRef,
  onClose,
  onSave,
}: EditTransactionModalProps) {
  const { locale, t } = useI18n();
  const { mode, isFull, isOff } = useMotion();
  const [closing, setClosing] = React.useState(false);
  const closeTimerRef = React.useRef<number | null>(null);
  const openerRef = React.useRef<HTMLElement | null>(null);
  const formRef = React.useRef<HTMLFormElement | null>(null);
  const [type, setType] = React.useState<"income" | "expense" | "goal_transfer">(
    transaction.type
  );
  const [amount, setAmount] = React.useState(String(transaction.amount));
  const [categoryId, setCategoryId] = React.useState<string | null>(
    transaction.category_id
  );
  const [txDate, setTxDate] = React.useState(transaction.tx_date);
  const [item, setItem] = React.useState(transaction.item ?? "");
  const [note, setNote] = React.useState(transaction.note ?? "");
  const [needWant, setNeedWant] = React.useState<"need" | "want" | null>(
    transaction.need_want
  );
  const [isPrivate, setIsPrivate] = React.useState(transaction.is_private);
  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [receipts, setReceipts] = React.useState<ReceiptListItem[]>([]);
  const [loadingReceipts, setLoadingReceipts] = React.useState(true);
  const [uploadingReceipt, setUploadingReceipt] = React.useState(false);
  const [receiptError, setReceiptError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/transactions/${transaction.id}/receipts`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { receipts?: ReceiptListItem[] } | null) => {
        if (active && data?.receipts) {
          setReceipts(data.receipts);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingReceipts(false);
      });
    return () => {
      active = false;
    };
  }, [transaction.id]);

  const requestClose = React.useCallback(() => {
    const restoreFocus = () => {
      const target = triggerRef?.current ?? openerRef.current;
      if (target && typeof target.focus === "function" && target.isConnected) {
        window.requestAnimationFrame(() => target.focus());
      }
    };

    if (!isFull) {
      onClose();
      restoreFocus();
      return;
    }
    if (closing) return;
    setClosing(true);
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setClosing(false);
      onClose();
      restoreFocus();
    }, 120);
  }, [closing, isFull, onClose, triggerRef]);

  React.useEffect(() => {
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      openerRef.current = document.activeElement;
    }
    const timers = closeTimerRef;
    return () => {
      if (timers.current !== null) window.clearTimeout(timers.current);
    };
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose]);

  const handleUploadModalReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setReceiptError(null);
    if (receipts.length >= MAX_RECEIPT_FILES) {
      setReceiptError(t("add.receiptMaxReached"));
      return;
    }
    const prepared = await prepareReceiptFileForUpload(file);
    if (!prepared.ok) {
      setReceiptError(
        prepared.code === "too_large"
          ? t("add.receiptTooLarge")
          : t("add.receiptInvalidType")
      );
      return;
    }
    setUploadingReceipt(true);
    try {
      const fd = new FormData();
      fd.append("file", prepared.file);
      const res = await fetch(`/api/transactions/${transaction.id}/receipts`, {
        method: "POST",
        body: fd,
      });
      if (!res.ok) {
        setReceiptError(t("add.receiptUploadFailed"));
        return;
      }
      const data = (await res.json()) as { receipt?: ReceiptListItem };
      if (data.receipt) {
        setReceipts((prev) => [...prev, data.receipt!]);
      }
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleDeleteModalReceipt = async (receiptId: string) => {
    setReceiptError(null);
    const res = await fetch(
      `/api/transactions/${transaction.id}/receipts/${receiptId}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setReceipts((prev) => prev.filter((r) => r.id !== receiptId));
    } else {
      setReceiptError(t("add.receiptDeleteFailed"));
    }
  };

  const typeCategories = categories.filter((c) => c.type === type);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedAmount = positiveMoneySchema.safeParse(amount);
    if (!parsedAmount.success) {
      setErrorMsg(t("validation.invalidAmount"));
      return;
    }
    const parsedDate = isoDateSchema.safeParse(txDate);
    if (!parsedDate.success) {
      setErrorMsg(t("validation.invalidDate"));
      return;
    }

    setSaving(true);
    try {
      await onSave(transaction, {
        type,
        amount: parsedAmount.data,
        category_id: categoryId,
        tx_date: parsedDate.data,
        item: item.trim() || null,
        note: note.trim() || null,
        need_want: type === "expense" ? needWant : null,
        is_private: isPrivate,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const origin = React.useMemo(
    () =>
      originRect
        ? computeOriginFromRect(originRect)
        : { originX: "50%", originY: "50%" },
    [originRect]
  );

  const { dragY, isDragging, sheetGestureProps } = useSheetGesture({
    open: true,
    mode,
    panelRef: formRef,
    onDismiss: requestClose,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-tx-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <form
        ref={formRef}
        {...sheetGestureProps}
        onSubmit={handleSubmit}
        data-closing={closing ? "true" : "false"}
        data-testid="edit-transaction-modal-form"
        style={
          {
            "--origin-x": origin.originX,
            "--origin-y": origin.originY,
            ...(dragY !== 0
              ? {
                  transform: `translate3d(0, ${dragY}px, 0)`,
                  transition: isDragging
                    ? "none"
                    : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
                }
              : {}),
            ...(mode === "full" && !closing
              ? { viewTransitionName: "mm-tx-expand" }
              : {}),
          } as React.CSSProperties
        }
        className={`${
          isOff ? "" : "mm-origin-sheet"
        } max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto overscroll-y-contain rounded-3xl border border-border bg-card p-5 shadow-xl`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="edit-tx-title" className="text-base font-semibold">
            {t("today.editEntryTitle")}
          </h2>
          <button
            type="button"
            aria-label={t("common.cancel")}
            onClick={requestClose}
            className="hit-extend flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border hover:bg-muted"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {type === "goal_transfer" ? (
          <div className="rounded-xl bg-accent px-3 py-2 text-center text-xs font-semibold text-accent-foreground">
            {t("decisions.goalTransferBadge")}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {(["expense", "income"] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setType(opt)}
                className={`min-h-11 cursor-pointer rounded-xl text-xs font-semibold ${
                  type === opt
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background text-muted-foreground"
                }`}
              >
                {t(`add.${opt}`)}
              </button>
            ))}
          </div>
        )}

        <div>
          <label htmlFor="edit-amount" className="mb-1 block text-xs font-medium">
            {t("add.amountLabel")}
          </label>
          <input
            id="edit-amount"
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {type !== "goal_transfer" && (
            <div>
              <label htmlFor="edit-cat" className="mb-1 block text-xs font-medium">
                {t("add.categoryLabel")}
              </label>
              <select
                id="edit-cat"
                value={categoryId ?? ""}
                onChange={(e) => setCategoryId(e.target.value || null)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {typeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {resolveCategoryLabel(c, locale)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="edit-date" className="mb-1 block text-xs font-medium">
              {t("add.dateLabel")}
            </label>
            <input
              id="edit-date"
              type="date"
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>

        <div>
          <label htmlFor="edit-item" className="mb-1 block text-xs font-medium">
            {t("add.itemLabel")}
          </label>
          <input
            id="edit-item"
            type="text"
            value={item}
            onChange={(e) => setItem(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div>
          <label htmlFor="edit-note" className="mb-1 block text-xs font-medium">
            {t("add.noteLabel")}
          </label>
          <input
            id="edit-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {type === "expense" && (
          <div className="grid grid-cols-2 gap-2">
            {(["need", "want"] as const).map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setNeedWant((prev) => (prev === tag ? null : tag))}
                className={`min-h-11 cursor-pointer rounded-xl border text-xs font-medium ${
                  needWant === tag
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border bg-background text-muted-foreground"
                }`}
              >
                {t(`add.${tag}`)}
              </button>
            ))}
          </div>
        )}

        {hasHousehold && (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="size-4 accent-primary"
            />
            <span>{t("add.privateLabel")}</span>
          </label>
        )}

        {/* Receipts section (signed URLs) */}
        <div className="space-y-2 rounded-2xl border border-border bg-background/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold">{t("add.attachReceiptTitle")}</p>
              <p className="text-[11px] text-muted-foreground">
                {t("add.attachReceiptHint", {
                  count: receipts.length,
                  max: MAX_RECEIPT_FILES,
                })}
              </p>
            </div>
            {receipts.length < MAX_RECEIPT_FILES && (
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 text-xs font-semibold hover:bg-muted">
                {uploadingReceipt ? (
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Paperclip className="size-3.5 text-primary" aria-hidden="true" />
                )}
                <span>{t("add.attachReceiptButton")}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf,.pdf,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => void handleUploadModalReceipt(e)}
                  className="sr-only"
                />
              </label>
            )}
          </div>

          {receiptError && (
            <p role="alert" className="text-xs font-medium text-expense">
              {receiptError}
            </p>
          )}

          {loadingReceipts ? (
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
              <span>{t("common.loading")}</span>
            </p>
          ) : receipts.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              {t("add.noReceiptsAttached")}
            </p>
          ) : (
            <ul className="space-y-2">
              {receipts.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-2 text-xs"
                >
                  {r.signedUrl && r.mime_type.startsWith("image/") ? (
                    <a
                      href={r.signedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-w-0 flex-1 items-center gap-2 hover:underline"
                    >
                      {/* Short-lived signed storage URLs should not pass through next/image cache */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={r.signedUrl}
                        alt={r.file_name}
                        className="size-10 shrink-0 rounded-lg object-cover"
                      />
                      <span className="truncate">{r.file_name}</span>
                    </a>
                  ) : r.signedUrl ? (
                    <a
                      href={r.signedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-w-0 flex-1 items-center gap-2 text-primary hover:underline"
                    >
                      <FileText className="size-5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{r.file_name}</span>
                    </a>
                  ) : (
                    <span className="truncate text-muted-foreground">
                      {r.file_name}
                    </span>
                  )}

                  <button
                    type="button"
                    aria-label={t("add.removeReceiptAria")}
                    onClick={() => void handleDeleteModalReceipt(r.id)}
                    className="hit-extend flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-expense"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-expense">
            {errorMsg}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="btn-brand-primary min-h-11 flex-1 cursor-pointer rounded-xl text-sm font-semibold disabled:opacity-60"
          >
            {saving ? t("common.saving") : t("today.saveChanges")}
          </button>
          <button
            type="button"
            onClick={requestClose}
            className="min-h-11 cursor-pointer rounded-xl border border-border px-4 text-sm font-medium"
          >
            {t("common.cancel")}
          </button>
        </div>
      </form>
    </div>
  );
}
