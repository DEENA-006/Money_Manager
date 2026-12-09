"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  FileText,
  LayoutGrid,
  LoaderCircle,
  Lock,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { addDaysIso } from "@/lib/recurring/schedule";
import {
  addWholeUnitsToDecimalString,
  formatCurrency,
  formatLiveAmountDisplay,
} from "@/lib/format/currency";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { CategoryIcon } from "@/lib/categories/icons";
import { parseSmartBarInput } from "@/lib/parser/smart-bar";
import { prepareReceiptFileForUpload } from "@/lib/receipts/client-compress";
import {
  createSpeechRecognitionSession,
  isSpeechRecognitionSupported,
} from "@/lib/voice/speech";
import { MAX_RECEIPT_FILES } from "@/lib/validation/phase5";
import {
  buildFrequentSuggestions,
  rankCategoriesByUsage,
  type FrequentEntrySuggestion,
} from "@/lib/quick-add/suggestions";
import type {
  LocalCategory,
  LocalSettings,
  LocalShortcut,
  LocalTransaction,
} from "@/lib/offline/db";
import { getLocalDb } from "@/lib/offline/db";
import {
  saveTransactionOfflineFirst,
  updateOrDeleteTransactionOfflineFirst,
} from "@/lib/offline/sync";
import { positiveMoneySchema, shortcutCreateSchema } from "@/lib/validation/phase1";
import { useI18n } from "@/components/providers/i18n-provider";
import { useSync } from "@/components/providers/sync-provider";
import { cn } from "@/lib/utils";

const SESSION_TYPE_KEY = "mm_session_tx_type";
const QUICK_CHIPS = [10, 50, 100, 500] as const;

export interface QuickAddFormProps {
  mode: "page" | "sheet";
  userId: string;
  settings: LocalSettings | null;
  categories: LocalCategory[];
  shortcuts: LocalShortcut[];
  transactions: LocalTransaction[];
  hasHousehold: boolean;
  initialDate?: string | null;
  onTransactionSaved: (tx: LocalTransaction) => void;
  onTransactionRemoved: (txId: string) => void;
  onShortcutCreated: (shortcut: LocalShortcut) => void;
  onShortcutDeleted: (shortcutId: string) => void;
  onClose?: () => void;
}

export function QuickAddForm({
  mode,
  userId,
  settings,
  categories,
  shortcuts,
  transactions,
  hasHousehold,
  initialDate,
  onTransactionSaved,
  onTransactionRemoved,
  onShortcutCreated,
  onShortcutDeleted,
  onClose,
}: QuickAddFormProps) {
  const { locale, t } = useI18n();
  const { refreshSyncState } = useSync();

  const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = settings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = settings?.number_format ?? "auto";

  const todayDate = React.useMemo(
    () => getLocalDateKeyInTimezone(new Date(), timezone),
    [timezone]
  );
  const yesterdayDate = React.useMemo(() => addDaysIso(todayDate, -1), [todayDate]);

  const [typeOverride, setTypeOverride] = React.useState<"expense" | "income" | null>(
    null
  );
  const sessionType = React.useSyncExternalStore(
    React.useCallback(() => () => {}, []),
    () => {
      const saved = window.sessionStorage.getItem(SESSION_TYPE_KEY);
      return saved === "income" || saved === "expense" ? saved : "expense";
    },
    () => "expense" as const
  );
  const type = typeOverride ?? sessionType;

  const [smartText, setSmartText] = React.useState("");
  const [amountStr, setAmountStr] = React.useState("");
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<string | null>(
    null
  );
  const [txDateOverride, setTxDateOverride] = React.useState<string | null>(
    initialDate ?? null
  );
  const txDate = txDateOverride ?? todayDate;

  const [item, setItem] = React.useState("");
  const [note, setNote] = React.useState("");
  const [needWant, setNeedWant] = React.useState<"need" | "want" | null>(null);
  const [isPrivate, setIsPrivate] = React.useState(false);

  const [showMoreCategories, setShowMoreCategories] = React.useState(false);
  const [showMoreDetails, setShowMoreDetails] = React.useState(false);
  const [showShortcutModal, setShowShortcutModal] = React.useState(false);
  const [showDateInput, setShowDateInput] = React.useState(false);

  // Voice & receipt attachment state (Phase 5)
  const speechSupported = React.useSyncExternalStore(
    React.useCallback(() => () => {}, []),
    () => isSpeechRecognitionSupported(),
    () => false
  );
  const [isListening, setIsListening] = React.useState(false);
  const [voiceErrorMsg, setVoiceErrorMsg] = React.useState<string | null>(null);
  const [entrySource, setEntrySource] = React.useState<"manual" | "voice">("manual");
  const speechSessionRef = React.useRef<{
    start: () => boolean;
    stop: () => void;
  } | null>(null);
  const [pendingReceipts, setPendingReceipts] = React.useState<
    Array<{ id: string; file: File; previewUrl: string | null }>
  >([]);
  const [receiptError, setReceiptError] = React.useState<string | null>(null);

  React.useEffect(() => {
    return () => {
      speechSessionRef.current?.stop();
    };
  }, []);

  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [coinDropPulse, setCoinDropPulse] = React.useState(0);
  const [toast, setToast] = React.useState<{
    message: string;
    undoTx?: LocalTransaction;
  } | null>(null);
  const [duplicatePrompt, setDuplicatePrompt] = React.useState<{
    date: string;
    amount: string;
    item: string | null;
  } | null>(null);

  // Shortcut form state
  const [shortcutName, setShortcutName] = React.useState("");
  const [shortcutAmount, setShortcutAmount] = React.useState("");
  const [shortcutType, setShortcutType] = React.useState<"expense" | "income">(
    "expense"
  );
  const [shortcutCategoryId, setShortcutCategoryId] = React.useState<string | null>(
    null
  );
  const [shortcutError, setShortcutError] = React.useState<string | null>(null);

  const amountInputRef = React.useRef<HTMLInputElement | null>(null);
  const dateInputRef = React.useRef<HTMLInputElement | null>(null);
  const longPressTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      amountInputRef.current?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    if (!showMoreCategories && !duplicatePrompt && !showShortcutModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowMoreCategories(false);
        setDuplicatePrompt(null);
        setShowShortcutModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showMoreCategories, duplicatePrompt, showShortcutModal]);

  const handleTypeSelect = (nextType: "expense" | "income") => {
    setTypeOverride(nextType);
    setSelectedCategoryId(null);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(SESSION_TYPE_KEY, nextType);
    }
  };

  const rankedCategories = React.useMemo(
    () => rankCategoriesByUsage(categories, transactions, type),
    [categories, transactions, type]
  );

  // Show top 5 categories + "More" tile (keeping selected category visible if chosen from More/Smart Bar)
  const { visibleTiles, hasMoreCategories } = React.useMemo(() => {
    if (rankedCategories.length <= 6) {
      return { visibleTiles: rankedCategories, hasMoreCategories: false };
    }
    const topFive = rankedCategories.slice(0, 5);
    if (selectedCategoryId && !topFive.some((c) => c.id === selectedCategoryId)) {
      const selectedCat = rankedCategories.find((c) => c.id === selectedCategoryId);
      if (selectedCat) {
        return {
          visibleTiles: [...topFive.slice(0, 4), selectedCat],
          hasMoreCategories: true,
        };
      }
    }
    return { visibleTiles: topFive, hasMoreCategories: true };
  }, [rankedCategories, selectedCategoryId]);

  const frequentSuggestions = React.useMemo(
    () => buildFrequentSuggestions({ shortcuts, transactions }),
    [shortcuts, transactions]
  );

  const smartParsed = React.useMemo(
    () => parseSmartBarInput(smartText, categories, todayDate, locale),
    [smartText, categories, todayDate, locale]
  );

  const handleSmartBarChange = (nextText: string, fromVoice = false) => {
    setSmartText(nextText);
    setErrorMsg(null);
    if (!fromVoice && nextText.trim() === "") {
      setEntrySource("manual");
    }
    const parsed = parseSmartBarInput(nextText, categories, todayDate, locale);
    if (!parsed.hasAnySignal) {
      return;
    }

    if (parsed.type && parsed.type !== type) {
      setTypeOverride(parsed.type);
    }
    setAmountStr(parsed.amount ?? "");
    setSelectedCategoryId(parsed.categoryId ?? null);
    if (parsed.txDate) {
      setTxDateOverride(parsed.txDate);
    }
    if (parsed.item !== null) {
      setItem(parsed.item);
    }
  };

  const handleToggleVoice = () => {
    if (!speechSupported) return;
    setVoiceErrorMsg(null);
    if (isListening) {
      speechSessionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const session = createSpeechRecognitionSession({
      locale,
      onTranscript: (spoken) => {
        setEntrySource("voice");
        handleSmartBarChange(spoken, true);
      },
      onError: (code) => {
        setIsListening(false);
        setVoiceErrorMsg(
          code === "not-allowed"
            ? t("add.voicePermissionDenied")
            : t("add.voiceFailedError")
        );
      },
      onEnd: () => {
        setIsListening(false);
      },
    });
    speechSessionRef.current = session;
    const started = session.start();
    if (started) {
      setIsListening(true);
    } else {
      setVoiceErrorMsg(t("add.voiceFailedError"));
    }
  };

  const handleReceiptFilesChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (fileList.length === 0) return;

    setReceiptError(null);
    const availableSlots = MAX_RECEIPT_FILES - pendingReceipts.length;
    if (availableSlots <= 0) {
      setReceiptError(t("add.receiptMaxReached"));
      return;
    }

    if (fileList.length > availableSlots) {
      setReceiptError(t("add.receiptMaxReached"));
    }

    const toProcess = fileList.slice(0, availableSlots);
    const added: Array<{ id: string; file: File; previewUrl: string | null }> = [];
    for (const rawFile of toProcess) {
      const prepared = await prepareReceiptFileForUpload(rawFile);
      if (!prepared.ok) {
        setReceiptError(
          prepared.code === "too_large"
            ? t("add.receiptTooLarge")
            : t("add.receiptInvalidType")
        );
        continue;
      }
      const previewUrl =
        prepared.file.type.startsWith("image/") &&
        typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(prepared.file)
          : null;
      added.push({
        id: crypto.randomUUID(),
        file: prepared.file,
        previewUrl,
      });
    }
    if (added.length > 0) {
      setPendingReceipts((prev) => [...prev, ...added].slice(0, MAX_RECEIPT_FILES));
    }
  };

  const handleRemovePendingReceipt = (receiptId: string) => {
    setReceiptError(null);
    setPendingReceipts((prev) => {
      const target = prev.find((r) => r.id === receiptId);
      if (target?.previewUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((r) => r.id !== receiptId);
    });
  };

  const displayAmount = React.useMemo(
    () => formatLiveAmountDisplay(amountStr, { currency, numberFormat, locale }),
    [amountStr, currency, numberFormat, locale]
  );

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const prevDisplay = displayAmount;
    const rawVal = e.target.value;

    // Handle backspacing over a grouping comma cleanly
    let nextClean = rawVal.replace(/[^0-9.]/g, "");
    const prevClean = amountStr;
    if (
      rawVal.length < prevDisplay.length &&
      nextClean === prevClean &&
      prevClean.length > 0
    ) {
      nextClean = prevClean.slice(0, -1);
    }

    const firstDot = nextClean.indexOf(".");
    if (firstDot !== -1) {
      const intPart = nextClean.slice(0, firstDot).slice(0, 10);
      const decPart = nextClean
        .slice(firstDot + 1)
        .replace(/\./g, "")
        .slice(0, 2);
      nextClean = `${intPart}.${decPart}`;
    } else {
      nextClean = nextClean.slice(0, 10);
    }

    setAmountStr(nextClean);
  };

  const handleQuickAddChip = (delta: number) => {
    setErrorMsg(null);
    setAmountStr((prev) => addWholeUnitsToDecimalString(prev, delta, currency));
    amountInputRef.current?.focus({ preventScroll: true });
  };

  const isAmountValid = positiveMoneySchema.safeParse(amountStr).success;
  const activeCategory = React.useMemo(
    () => rankedCategories.find((c) => c.id === selectedCategoryId) ?? null,
    [rankedCategories, selectedCategoryId]
  );
  const canSave = isAmountValid && Boolean(activeCategory) && !saving;

  const disabledReason = !isAmountValid
    ? t("add.disabledNeedAmount")
    : !activeCategory
      ? t("add.disabledNeedCategory")
      : null;

  const resetForNextEntry = () => {
    speechSessionRef.current?.stop();
    setIsListening(false);
    setEntrySource("manual");
    setVoiceErrorMsg(null);
    setSmartText("");
    setAmountStr("");
    setItem("");
    setNote("");
    setNeedWant(null);
    setDuplicatePrompt(null);
    setErrorMsg(null);
    setReceiptError(null);
    setPendingReceipts((prev) => {
      for (const r of prev) {
        if (r.previewUrl && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(r.previewUrl);
        }
      }
      return [];
    });
    window.setTimeout(() => {
      amountInputRef.current?.focus({ preventScroll: true });
    }, 30);
  };

  const triggerSuccessFeedback = (message: string, savedTx: LocalTransaction) => {
    setCoinDropPulse((c) => c + 1);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(15);
      } catch {
        // Ignore if unsupported
      }
    }
    setToast({ message, undoTx: savedTx });
  };

  const submitTransaction = async (confirmDuplicate: boolean) => {
    const parsedAmount = positiveMoneySchema.safeParse(amountStr);
    if (!parsedAmount.success) {
      setErrorMsg(
        t(parsedAmount.error.issues[0]?.message ?? "validation.invalidAmount")
      );
      return;
    }
    if (!activeCategory) {
      setErrorMsg(t("add.disabledNeedCategory"));
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const result = await saveTransactionOfflineFirst({
        user_id: userId,
        household_id: settings?.active_household_id ?? null,
        category_id: activeCategory.id,
        type,
        amount: parsedAmount.data,
        currency,
        timezone,
        item: item.trim() || null,
        note: note.trim() || null,
        tx_date: txDate,
        need_want: type === "expense" ? needWant : null,
        is_private: isPrivate,
        source: entrySource,
        confirm_duplicate: confirmDuplicate,
      });

      if (!result.ok) {
        if ("duplicate" in result) {
          setDuplicatePrompt({
            date: result.duplicate.tx_date,
            amount: result.duplicate.amount,
            item: result.duplicate.item,
          });
        } else {
          setErrorMsg(t("validation.invalidAmount"));
        }
        return;
      }

      let receiptUploadWarning = false;
      if (pendingReceipts.length > 0 && !result.queuedOffline) {
        for (const pending of pendingReceipts) {
          const fd = new FormData();
          fd.append("file", pending.file);
          try {
            const upRes = await fetch(
              `/api/transactions/${result.transaction.id}/receipts`,
              { method: "POST", body: fd }
            );
            if (!upRes.ok) receiptUploadWarning = true;
          } catch {
            receiptUploadWarning = true;
          }
        }
      } else if (pendingReceipts.length > 0 && result.queuedOffline) {
        receiptUploadWarning = true;
      }

      onTransactionSaved(result.transaction);
      await refreshSyncState();
      resetForNextEntry();
      triggerSuccessFeedback(
        receiptUploadWarning
          ? t("add.savedReceiptPendingNotice")
          : result.queuedOffline
            ? t("add.savedOfflineToast")
            : t("add.savedToast"),
        result.transaction
      );
    } finally {
      setSaving(false);
    }
  };

  const handleFillFromFrequent = (entry: FrequentEntrySuggestion) => {
    setErrorMsg(null);
    setTypeOverride(entry.type);
    setAmountStr(entry.amount.replace(/\.00$/, ""));
    setSelectedCategoryId(entry.category_id);
    setItem(entry.label);
    setNeedWant(entry.need_want);
    setIsPrivate(entry.is_private);
    setToast({ message: `${t("add.fillApplied")}: ${entry.label}` });
  };

  const handleInstantSaveFrequent = async (entry: FrequentEntrySuggestion) => {
    setSaving(true);
    setErrorMsg(null);
    const nowIso = new Date().toISOString();
    const optimisticTx: LocalTransaction = {
      id: `opt-${crypto.randomUUID()}`,
      user_id: userId,
      household_id: settings?.active_household_id ?? null,
      category_id: entry.category_id,
      goal_id: null,
      type: entry.type,
      amount: entry.amount,
      currency,
      item: entry.label,
      note: null,
      tx_date: txDate,
      tx_at: nowIso,
      need_want: entry.type === "expense" ? entry.need_want : null,
      is_private: entry.is_private,
      source: "manual",
      client_tx_id: crypto.randomUUID(),
      recurring_rule_id: null,
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    };
    onTransactionSaved(optimisticTx);
    triggerSuccessFeedback(
      `${t("add.shortcutSavedToast")}: ${entry.label}`,
      optimisticTx
    );
    try {
      const result = await saveTransactionOfflineFirst({
        user_id: userId,
        household_id: settings?.active_household_id ?? null,
        category_id: entry.category_id,
        type: entry.type,
        amount: entry.amount,
        currency,
        timezone,
        item: entry.label,
        note: null,
        tx_date: txDate,
        need_want: entry.type === "expense" ? entry.need_want : null,
        is_private: entry.is_private,
        source: "manual",
        confirm_duplicate: true,
      });

      if (result.ok) {
        onTransactionRemoved(optimisticTx.id);
        onTransactionSaved(result.transaction);
        setToast({
          message: `${t("add.shortcutSavedToast")}: ${entry.label}`,
          undoTx: result.transaction,
        });
        await refreshSyncState();
      } else {
        onTransactionRemoved(optimisticTx.id);
        setErrorMsg(t("validation.invalidAmount"));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleUndoToastTx = async (tx: LocalTransaction) => {
    onTransactionRemoved(tx.id);
    setToast({ message: t("today.deletedToast") });
    await updateOrDeleteTransactionOfflineFirst(userId, tx, {
      deleted_at: new Date().toISOString(),
    });
    await refreshSyncState();
  };

  const handleCreateShortcut = async (e: React.FormEvent) => {
    e.preventDefault();
    setShortcutError(null);

    const fallbackCat =
      shortcutCategoryId ??
      categories.find((c) => !c.is_hidden && c.type === shortcutType)?.id ??
      null;

    const parsed = shortcutCreateSchema.safeParse({
      name: shortcutName,
      amount: shortcutAmount,
      type: shortcutType,
      category_id: fallbackCat,
    });

    if (!parsed.success) {
      setShortcutError(t(parsed.error.issues[0]?.message ?? "validation.required"));
      return;
    }

    try {
      const res = await fetch("/api/shortcuts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (!res.ok) {
        setShortcutError(t("settings.saveError"));
        return;
      }
      const body = (await res.json()) as { shortcut: LocalShortcut };
      const db = getLocalDb();
      await db.shortcuts.put(body.shortcut);
      onShortcutCreated(body.shortcut);
      setShortcutName("");
      setShortcutAmount("");
      setShowShortcutModal(false);
    } catch {
      setShortcutError(t("settings.saveError"));
    }
  };

  const handleDeleteShortcut = async (id: string) => {
    const res = await fetch(`/api/shortcuts/${id}`, { method: "DELETE" });
    if (res.ok) {
      const db = getLocalDb();
      await db.shortcuts.delete(id);
      onShortcutDeleted(id);
    }
  };

  const saveLabel = isAmountValid
    ? t("add.saveWithAmount", {
        amount: formatCurrency(amountStr, { currency, numberFormat, locale }),
      })
    : t("add.saveEntry");

  const highlightAmountUnclear =
    smartText.trim().length > 0 && smartParsed.unclearAmount && !isAmountValid;
  const highlightCategoryUnclear =
    smartText.trim().length > 0 && smartParsed.unclearCategory && !selectedCategoryId;

  return (
    <div className="mx-auto w-full max-w-lg space-y-2.5">
      {/* a. Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold tracking-tight">
          {t("add.title")}
        </h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShortcutType(type);
              setShortcutCategoryId(activeCategory?.id ?? null);
              setShowShortcutModal(true);
            }}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-4 text-primary" aria-hidden="true" />
            <span>{t("add.addShortcut")}</span>
          </button>

          {mode === "sheet" && onClose && (
            <button
              type="button"
              aria-label={t("add.closeSheet")}
              onClick={onClose}
              className="hit-extend flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Confirmation Toast with Coin-Drop Animation & Undo (Interruptible) */}
      {toast && (
        <div
          key={coinDropPulse}
          role="status"
          aria-live="polite"
          className="animate-coin-drop flex items-center justify-between gap-2 rounded-2xl border border-primary/40 bg-accent px-3.5 py-2.5 text-xs font-medium text-accent-foreground"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <Coins className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{toast.message}</span>
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {toast.undoTx && (
              <button
                type="button"
                onClick={() => void handleUndoToastTx(toast.undoTx!)}
                className="min-h-11 cursor-pointer rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("common.undo")}
              </button>
            )}
            <button
              type="button"
              aria-label={t("common.dismiss")}
              onClick={() => setToast(null)}
              className="hit-extend flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* b. SMART BAR */}
      <div className="space-y-1.5">
        <div className="relative flex items-center">
          <Sparkles
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-primary"
            aria-hidden="true"
          />
          <input
            type="text"
            value={smartText}
            onChange={(e) => handleSmartBarChange(e.target.value)}
            aria-label={t("add.smartBarLabel")}
            placeholder={t("add.smartBarPlaceholder")}
            className={cn(
              "h-11 w-full rounded-2xl border border-input bg-card pl-10 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              speechSupported ? "pr-22" : "pr-10"
            )}
          />
          <div className="absolute right-0.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
            {smartText && (
              <button
                type="button"
                aria-label={t("add.clear")}
                onClick={() => {
                  setSmartText("");
                  setEntrySource("manual");
                }}
                className="hit-extend flex size-10 cursor-pointer items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
            {speechSupported && (
              <button
                type="button"
                aria-label={
                  isListening ? t("add.voiceStopLabel") : t("add.voiceStartLabel")
                }
                aria-pressed={isListening}
                onClick={handleToggleVoice}
                className={cn(
                  "hit-extend flex size-10 cursor-pointer items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isListening
                    ? "bg-expense-muted text-expense motion-safe:animate-pulse"
                    : "text-primary hover:bg-muted"
                )}
              >
                {isListening ? (
                  <MicOff className="size-4" aria-hidden="true" />
                ) : (
                  <Mic className="size-4" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>

        {!speechSupported && (
          <p className="px-1 text-[11px] text-muted-foreground">
            {t("add.voiceUnsupportedHint")}
          </p>
        )}

        {isListening && (
          <p className="px-1 text-xs font-medium text-primary">
            {t("add.voiceListeningHint")}
          </p>
        )}

        {voiceErrorMsg && (
          <p role="alert" className="px-1 text-xs font-medium text-expense">
            {voiceErrorMsg}
          </p>
        )}

        {smartText.trim() && (
          <div className="flex flex-wrap items-center gap-2 px-1 text-xs">
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-accent px-2.5 py-0.5 font-medium text-accent-foreground">
              <Check className="size-3" aria-hidden="true" />
              {t("add.looksRight")}
            </span>
            {smartParsed.item && (
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                {smartParsed.item}
              </span>
            )}
            {smartParsed.categoryLabel && (
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                {smartParsed.categoryLabel}
              </span>
            )}
            {smartParsed.dateLabel && (
              <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-muted-foreground">
                {smartParsed.txDate}
              </span>
            )}
            {(highlightAmountUnclear || highlightCategoryUnclear) && (
              <span className="text-warning font-medium">{t("add.unclearHint")}</span>
            )}
          </div>
        )}
      </div>

      {/* c. BIG AMOUNT FIELD (Native Phone Decimal Keyboard, Live Currency Grouping) */}
      <div
        className={cn(
          "card-gold-surface rounded-2xl bg-card px-4 py-2.5 transition-colors",
          highlightAmountUnclear && "ring-2 ring-warning border-warning"
        )}
      >
        <label htmlFor="quick-add-amount" className="sr-only">
          {t("add.amountLabel")}
        </label>
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-base font-semibold text-primary">
            {currency}
          </span>
          <input
            ref={amountInputRef}
            id="quick-add-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={displayAmount}
            onChange={handleAmountChange}
            placeholder="0"
            aria-label={t("add.amountLabel")}
            className="font-display min-w-0 flex-1 bg-transparent text-right text-3xl font-bold tracking-tight text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
          />
        </div>
      </div>

      {/* d. QUICK AMOUNT CHIPS (+10, +50, +100, +500, Clear) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {QUICK_CHIPS.map((val) => (
          <button
            key={val}
            type="button"
            onClick={() => handleQuickAddChip(val)}
            className="min-h-12 shrink-0 cursor-pointer rounded-xl border border-border bg-card px-3 font-mono text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            +{val}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setAmountStr("");
            amountInputRef.current?.focus({ preventScroll: true });
          }}
          className="ml-auto min-h-12 shrink-0 cursor-pointer rounded-xl border border-border bg-muted/60 px-3 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("add.clear")}
        </button>
      </div>

      {/* e. EXPENSE / INCOME SEGMENT (Distinct Colors + Icons + Labels) */}
      <div
        role="group"
        aria-label={t("settings.categoryTypeLabel")}
        className="grid grid-cols-2 gap-2 rounded-2xl border border-border bg-card p-1"
      >
        <button
          type="button"
          aria-pressed={type === "expense"}
          onClick={() => handleTypeSelect("expense")}
          className={cn(
            "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            type === "expense"
              ? "bg-expense-muted text-expense ring-1 ring-expense/40"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <ArrowDownRight className="size-4 shrink-0" aria-hidden="true" />
          <span>{t("add.expense")}</span>
        </button>

        <button
          type="button"
          aria-pressed={type === "income"}
          onClick={() => handleTypeSelect("income")}
          className={cn(
            "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            type === "income"
              ? "bg-income-muted text-income ring-1 ring-income/40"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
          <span>{t("add.income")}</span>
        </button>
      </div>

      {/* f. CATEGORY TILES (3 columns at 360px, icon above, name below, min 44px, top used + More) */}
      <div
        className={cn(
          "space-y-1.5 rounded-2xl p-1",
          highlightCategoryUnclear && "ring-2 ring-warning"
        )}
      >
        <p className="sr-only">{t("add.categoryLabel")}</p>
        {rankedCategories.length === 0 ? (
          <p className="rounded-2xl border border-border bg-card p-3 text-xs text-muted-foreground">
            {t("add.noCategories")}
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {visibleTiles.map((cat) => {
              const selected = activeCategory?.id === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setSelectedCategoryId(cat.id);
                    setErrorMsg(null);
                  }}
                  className={cn(
                    "relative flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "border-primary bg-accent text-accent-foreground ring-2 ring-primary"
                      : "border-border bg-card text-foreground hover:bg-muted"
                  )}
                >
                  {selected && (
                    <span className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-2.5" aria-hidden="true" />
                    </span>
                  )}
                  <CategoryIcon
                    name={cat.icon}
                    className={cn(
                      "size-4 shrink-0",
                      selected ? "text-primary" : "text-muted-foreground"
                    )}
                  />
                  <span className="max-w-full truncate text-[11px] font-medium">
                    {resolveCategoryLabel(cat, locale)}
                  </span>
                </button>
              );
            })}

            {hasMoreCategories && (
              <button
                type="button"
                onClick={() => setShowMoreCategories(true)}
                className="flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-border bg-card/70 px-2 py-1.5 text-center text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LayoutGrid className="size-4 shrink-0" aria-hidden="true" />
                <span className="text-[11px] font-medium">
                  {t("add.moreCategories")}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* j. STICKY SAVE BAR (visible above mobile nav without scrolling at 360px) */}
      <div
        className={cn(
          "z-20 space-y-1 rounded-2xl bg-background/95 pt-1 backdrop-blur-sm",
          mode === "page" ? "sticky bottom-[70px] md:bottom-2" : "sticky bottom-0 pb-1"
        )}
      >
        {errorMsg && (
          <p
            role="alert"
            className="rounded-xl bg-expense-muted px-3 py-1.5 text-xs font-medium text-expense"
          >
            {errorMsg}
          </p>
        )}

        <button
          type="button"
          disabled={!canSave}
          onClick={() => void submitTransaction(false)}
          className="btn-gold-gradient flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold shadow-md disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {saving ? (
            <LoaderCircle
              className="size-5 motion-safe:animate-spin"
              aria-hidden="true"
            />
          ) : (
            <Check className="size-5" aria-hidden="true" />
          )}
          <span>{saving ? t("common.saving") : saveLabel}</span>
        </button>

        {disabledReason && !saving && (
          <p className="text-center text-[11px] text-muted-foreground">
            {disabledReason}
          </p>
        )}
      </div>

      {/* g. FREQUENT ROW (User shortcuts first, then learned pairs) */}
      <section aria-label={t("add.frequentTitle")} className="space-y-1.5 pt-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("add.frequentTitle")}
        </p>
        {frequentSuggestions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-card/60 px-3.5 py-2.5 text-xs text-muted-foreground">
            {t("add.frequentEmptyHint")}
          </p>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {frequentSuggestions.map((entry) => (
              <div
                key={entry.key}
                className="inline-flex shrink-0 items-center overflow-hidden rounded-2xl border border-border bg-card"
              >
                <button
                  type="button"
                  onPointerDown={() => {
                    longPressTimerRef.current = window.setTimeout(() => {
                      void handleInstantSaveFrequent(entry);
                    }, 480);
                  }}
                  onPointerUp={() => {
                    if (longPressTimerRef.current) {
                      window.clearTimeout(longPressTimerRef.current);
                      longPressTimerRef.current = null;
                    }
                  }}
                  onPointerLeave={() => {
                    if (longPressTimerRef.current) {
                      window.clearTimeout(longPressTimerRef.current);
                      longPressTimerRef.current = null;
                    }
                  }}
                  onClick={() => handleFillFromFrequent(entry)}
                  className="inline-flex min-h-12 cursor-pointer items-center gap-2 px-3 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {entry.type === "income" ? (
                    <ArrowUpRight className="size-3.5 text-income" aria-hidden="true" />
                  ) : (
                    <ArrowDownRight
                      className="size-3.5 text-expense"
                      aria-hidden="true"
                    />
                  )}
                  <span className="max-w-28 truncate">{entry.label}</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCurrency(entry.amount, {
                      currency,
                      numberFormat,
                      locale,
                    })}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={saving}
                  aria-label={`${t("add.instantSave")} ${entry.label}`}
                  title={t("add.instantSave")}
                  onClick={() => void handleInstantSaveFrequent(entry)}
                  className="hit-extend flex min-h-12 min-w-11 cursor-pointer items-center justify-center border-l border-border text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Zap className="size-3.5" aria-hidden="true" />
                </button>

                {entry.isShortcut && entry.shortcutId && (
                  <button
                    type="button"
                    aria-label={`${t("add.deleteShortcut")} ${entry.label}`}
                    onClick={() => void handleDeleteShortcut(entry.shortcutId!)}
                    className="hit-extend flex min-h-12 min-w-11 cursor-pointer items-center justify-center border-l border-border text-muted-foreground hover:bg-expense-muted hover:text-expense focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* h. DATE CHIP (Today / Yesterday / Pick date) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={txDate === todayDate}
            onClick={() => {
              setTxDateOverride(todayDate);
              setShowDateInput(false);
            }}
            className={cn(
              "inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              txDate === todayDate
                ? "border-primary bg-accent text-accent-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            <Calendar className="size-3.5" aria-hidden="true" />
            <span>{t("add.todayChip")}</span>
          </button>

          <button
            type="button"
            aria-pressed={txDate === yesterdayDate}
            onClick={() => {
              setTxDateOverride(yesterdayDate);
              setShowDateInput(false);
            }}
            className={cn(
              "inline-flex min-h-12 cursor-pointer items-center rounded-xl border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              txDate === yesterdayDate
                ? "border-primary bg-accent text-accent-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            {t("add.yesterdayChip")}
          </button>

          <button
            type="button"
            aria-expanded={showDateInput}
            onClick={() => {
              setShowDateInput((v) => !v);
              window.setTimeout(() => dateInputRef.current?.focus(), 30);
            }}
            className={cn(
              "inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              txDate !== todayDate && txDate !== yesterdayDate
                ? "border-primary bg-accent font-mono text-accent-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            <span>
              {txDate !== todayDate && txDate !== yesterdayDate
                ? txDate
                : t("add.pickDateChip")}
            </span>
          </button>
        </div>

        {showDateInput && (
          <input
            ref={dateInputRef}
            type="date"
            aria-label={t("add.dateLabel")}
            value={txDate}
            onChange={(e) => {
              if (e.target.value) setTxDateOverride(e.target.value);
            }}
            className="h-11 w-full rounded-xl border border-input bg-card px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
      </div>

      {/* i. COLLAPSED "More details" SECTION */}
      <div className="rounded-2xl border border-border bg-card">
        <button
          type="button"
          aria-expanded={showMoreDetails}
          onClick={() => setShowMoreDetails((v) => !v)}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between px-4 text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{t("add.moreDetails")}</span>
          {showMoreDetails ? (
            <ChevronUp className="size-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-4" aria-hidden="true" />
          )}
        </button>

        {showMoreDetails && (
          <div className="space-y-3 border-t border-border p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="quick-add-item"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  {t("add.itemLabel")}
                </label>
                <input
                  id="quick-add-item"
                  type="text"
                  value={item}
                  onChange={(e) => setItem(e.target.value)}
                  placeholder={t("add.itemPlaceholder")}
                  className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <div>
                <label
                  htmlFor="quick-add-note"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  {t("add.noteLabel")}
                </label>
                <input
                  id="quick-add-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("add.notePlaceholder")}
                  className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            {type === "expense" && (
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {t("add.needWantLabel")}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(["need", "want"] as const).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={needWant === tag}
                      onClick={() => setNeedWant((prev) => (prev === tag ? null : tag))}
                      className={cn(
                        "min-h-11 cursor-pointer rounded-xl border text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        needWant === tag
                          ? "border-primary bg-accent text-accent-foreground"
                          : "border-border bg-background text-muted-foreground"
                      )}
                    >
                      {t(`add.${tag}`)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {hasHousehold && (
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-3 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                  className="size-4 accent-primary"
                />
                <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{t("add.privateLabel")}</span>
              </label>
            )}

            {/* Attach Receipt (up to 3 images or PDFs, <= 5 MB each) */}
            <div className="space-y-2 rounded-xl border border-border bg-background/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold">{t("add.attachReceiptTitle")}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {t("add.attachReceiptHint", {
                      count: pendingReceipts.length,
                      max: MAX_RECEIPT_FILES,
                    })}
                  </p>
                </div>
                <label
                  className={cn(
                    "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold hover:bg-muted",
                    pendingReceipts.length >= MAX_RECEIPT_FILES &&
                      "pointer-events-none opacity-50"
                  )}
                >
                  <Paperclip className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{t("add.attachReceiptButton")}</span>
                  <input
                    type="file"
                    multiple
                    disabled={pendingReceipts.length >= MAX_RECEIPT_FILES}
                    accept="image/jpeg,image/png,image/webp,application/pdf,.pdf,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => void handleReceiptFilesChosen(e)}
                    className="sr-only"
                  />
                </label>
              </div>

              {receiptError && (
                <p role="alert" className="text-xs font-medium text-expense">
                  {receiptError}
                </p>
              )}

              {pendingReceipts.length > 0 && (
                <ul className="grid gap-2 sm:grid-cols-3">
                  {pendingReceipts.map((r) => (
                    <li
                      key={r.id}
                      className="flex items-center gap-2 rounded-xl border border-border bg-card p-2 text-xs"
                    >
                      {r.previewUrl ? (
                        // Local blob URL preview cannot pass through next/image optimizer
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={r.previewUrl}
                          alt={r.file.name}
                          className="size-9 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <FileText
                          className="size-6 shrink-0 text-primary"
                          aria-hidden="true"
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate">{r.file.name}</span>
                      <button
                        type="button"
                        aria-label={t("add.removeReceiptAria")}
                        onClick={() => handleRemovePendingReceipt(r.id)}
                        className="hit-extend flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      {/* All Categories Bottom Sheet ("More" tile) */}
      {showMoreCategories && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="more-cats-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMoreCategories(false);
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
                onClick={() => setShowMoreCategories(false)}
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
                      setSelectedCategoryId(cat.id);
                      setShowMoreCategories(false);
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
            if (e.target === e.currentTarget) setDuplicatePrompt(null);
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
                onClick={() => void submitTransaction(true)}
                className="btn-brand-primary min-h-11 flex-1 cursor-pointer rounded-xl text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("add.addAnyway")}
              </button>
              <button
                type="button"
                onClick={() => setDuplicatePrompt(null)}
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
            if (e.target === e.currentTarget) setShowShortcutModal(false);
          }}
        >
          <form
            onSubmit={handleCreateShortcut}
            className="card-gold-surface mm-overlay-enter w-full max-w-md space-y-3 rounded-3xl bg-card p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="new-shortcut-title" className="font-display text-base font-bold">
                {t("add.addShortcut")}
              </h2>
              <button
                type="button"
                aria-label={t("common.cancel")}
                onClick={() => setShowShortcutModal(false)}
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
                  onClick={() => setShortcutType(opt)}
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
              onChange={(e) => setShortcutName(e.target.value)}
              placeholder={t("add.shortcutName")}
              aria-label={t("add.shortcutName")}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <input
              type="text"
              inputMode="decimal"
              value={shortcutAmount}
              onChange={(e) => setShortcutAmount(e.target.value)}
              placeholder={t("add.amountLabel")}
              aria-label={t("add.amountLabel")}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <select
              value={shortcutCategoryId ?? ""}
              onChange={(e) => setShortcutCategoryId(e.target.value || null)}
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
                onClick={() => setShowShortcutModal(false)}
                className="min-h-11 cursor-pointer rounded-xl border border-border px-4 text-xs font-medium"
              >
                {t("common.cancel")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
