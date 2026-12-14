"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  LoaderCircle,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { formatCurrency } from "@/lib/format/currency";
import {
  buildImportTemplateCsv,
  buildImportTemplateXlsx,
  detectDefaultColumnMapping,
  parseDateWithFormat,
  parseExcelOrCsvArrayBuffer,
  prepareTabularImportRows,
  validateImportSpreadsheetFile,
  type ColumnMappingConfig,
  type ImportDateFormat,
  type PreparedTabularRow,
  type TabularRawData,
} from "@/lib/import/tabular-parser";
import {
  normalizeMerchantKey,
  parseUpiBankHistoryText,
  type MerchantMappingRecord,
  type ParsedUpiBankEntry,
} from "@/lib/import/upi-parser";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import type { LocalCategory, LocalSettings } from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { isoDateSchema, positiveMoneySchema } from "@/lib/validation/phase1";
import { MAX_FILE_BYTES } from "@/lib/validation/phase5";
import { AppShell } from "@/components/layout/app-shell";
import { useI18n } from "@/components/providers/i18n-provider";
import { useSync } from "@/components/providers/sync-provider";
import {
  LazyHonestProgressBar,
  LazyMilestoneCelebration,
} from "@/components/motion/lazy-celebration";
import type { ProgressStepItem } from "@/components/motion/honest-progress";
import { claimNextUncelebratedMilestone, type MilestoneEvent } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface ImportBatchSummary {
  id: string;
  source: "upi_bank" | "excel_csv";
  file_name: string | null;
  added_count: number;
  skipped_count: number;
  needs_review_count: number;
  created_at: string;
  expires_at: string;
  undone_at: string | null;
}

interface CommitSummaryBanner {
  batchId: string | null;
  added: number;
  skipped: number;
  needsReview: number;
}

interface EditableSpreadsheetRow {
  rowIndex: number;
  txDate: string;
  amount: string;
  type: "income" | "expense";
  item: string;
  note: string;
  categoryId: string | null;
  merchantKey: string;
  included: boolean;
  reason: "missing_or_invalid_date" | "missing_or_invalid_amount" | null;
}

function triggerDownloadBlob(data: BlobPart, mime: string, name: string) {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ImportClient({
  userId,
  userEmail,
  displayName = null,
  initialSettings,
  initialCategories,
}: {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  initialSettings: LocalSettings | null;
  initialCategories: LocalCategory[];
}) {
  const { locale, t } = useI18n();
  const { isOnline, refreshSyncState } = useSync();
  const workspace = useWorkspaceData(userId, initialSettings);

  const settings = workspace.settings ?? initialSettings;
  const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = settings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = settings?.number_format ?? "auto";
  const todayDate = React.useMemo(
    () => getLocalDateKeyInTimezone(new Date(), timezone),
    [timezone]
  );

  const categories = React.useMemo(
    () => (workspace.categories.length > 0 ? workspace.categories : initialCategories),
    [workspace.categories, initialCategories]
  );

  const [activeTab, setActiveTab] = React.useState<"upi_bank" | "excel_csv">(
    "upi_bank"
  );
  const [mappings, setMappings] = React.useState<MerchantMappingRecord[]>([]);
  const [activeBatches, setActiveBatches] = React.useState<ImportBatchSummary[]>([]);
  const [rememberMappings, setRememberMappings] = React.useState(true);

  // UPI / Bank statement state
  const [upiText, setUpiText] = React.useState("");
  const [upiFileName, setUpiFileName] = React.useState<string | null>(null);
  const [upiRows, setUpiRows] = React.useState<ParsedUpiBankEntry[]>([]);

  // Spreadsheet import state
  const [sheetFileName, setSheetFileName] = React.useState<string | null>(null);
  const [rawTable, setRawTable] = React.useState<TabularRawData | null>(null);
  const [colMapping, setColMapping] = React.useState<ColumnMappingConfig>({
    dateCol: "",
    itemCol: "",
    amountCol: "",
    typeCol: "",
    categoryCol: "",
    noteCol: "",
  });
  const [dateFormat, setDateFormat] = React.useState<ImportDateFormat>("auto");
  const [sheetViewTab, setSheetViewTab] = React.useState<
    "all" | "needs_review" | "duplicates"
  >("all");
  const [rowOverrides, setRowOverrides] = React.useState<
    Map<number, Partial<EditableSpreadsheetRow>>
  >(new Map());

  const [busy, setBusy] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [commitBanner, setCommitBanner] = React.useState<CommitSummaryBanner | null>(
    null
  );
  const [undoToast, setUndoToast] = React.useState<string | null>(null);
  const [progressState, setProgressState] = React.useState<{
    title: string;
    steps: ProgressStepItem[];
    percent: number;
  } | null>(null);
  const [activeCelebration, setActiveCelebration] =
    React.useState<MilestoneEvent | null>(null);

  const loadImportMeta = React.useCallback(async () => {
    try {
      const res = await fetch("/api/import/mappings", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as {
        mappings?: MerchantMappingRecord[];
        activeBatches?: ImportBatchSummary[];
      };
      if (body.mappings) setMappings(body.mappings);
      if (body.activeBatches) setActiveBatches(body.activeBatches);
    } catch {
      // Non-fatal offline or pre-migration
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/import/mappings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          body: {
            mappings?: MerchantMappingRecord[];
            activeBatches?: ImportBatchSummary[];
          } | null
        ) => {
          if (!cancelled && body) {
            if (body.mappings) setMappings(body.mappings);
            if (body.activeBatches) setActiveBatches(body.activeBatches);
          }
        }
      )
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleParseUpiText = (overrideText?: string) => {
    setErrorMsg(null);
    setCommitBanner(null);
    const source = overrideText ?? upiText;
    if (!source.trim()) {
      setUpiRows([]);
      setErrorMsg(t("import.emptyInputError"));
      return;
    }
    const parsed = parseUpiBankHistoryText({
      rawText: source,
      categories,
      merchantMappings: mappings,
      todayDate,
      currency,
      locale,
    });
    setUpiRows(parsed);
  };

  const handleUpiTextFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErrorMsg(null);
    const lower = file.name.toLowerCase();
    if (file.size <= 0) {
      setErrorMsg(t("import.fileEmptyError"));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg(t("import.fileTooLargeError"));
      return;
    }
    if (!lower.endsWith(".csv") && !lower.endsWith(".txt")) {
      setErrorMsg(t("import.upiInvalidFileError"));
      return;
    }
    const text = await file.text();
    setUpiFileName(file.name);
    setUpiText(text);
    handleParseUpiText(text);
  };

  const updateUpiRow = (rowIndex: number, patch: Partial<ParsedUpiBankEntry>) => {
    setUpiRows((prev) =>
      prev.map((row) => {
        if (row.rowIndex !== rowIndex) return row;
        const next: ParsedUpiBankEntry = { ...row, ...patch };
        const dateOk = Boolean(
          next.txDate && isoDateSchema.safeParse(next.txDate).success
        );
        const amtOk = Boolean(
          next.amount && positiveMoneySchema.safeParse(next.amount).success
        );
        next.status = dateOk && amtOk ? "ready" : "needs_review";
        next.reason = !dateOk ? "missing_date" : !amtOk ? "missing_amount" : null;
        return next;
      })
    );
  };

  const handleCommitUpiRows = async () => {
    setErrorMsg(null);
    const selected = upiRows.filter((r) => r.accepted);
    const readyToSend = selected.filter(
      (r) =>
        r.txDate &&
        isoDateSchema.safeParse(r.txDate).success &&
        r.amount &&
        positiveMoneySchema.safeParse(r.amount).success &&
        r.merchant.trim().length > 0
    );
    const unresolvedCount = upiRows.filter((r) => r.status === "needs_review").length;

    if (readyToSend.length === 0) {
      setErrorMsg(t("import.noReadyRowsError"));
      return;
    }

    setBusy(true);
    setProgressState({
      title: t("motion.progressTitle"),
      percent: 30,
      steps: [
        { id: "save", label: t("motion.stepSavingEntries"), status: "active" },
        { id: "totals", label: t("motion.stepCalculatingTotals"), status: "pending" },
      ],
    });
    try {
      const res = await fetch("/api/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "upi_bank",
          file_name: upiFileName,
          rows: readyToSend.map((r) => ({
            tx_date: r.txDate!,
            amount: r.amount!,
            type: r.type,
            item: r.merchant.trim(),
            note: null,
            category_id: r.categoryId,
            need_want: null,
            merchant_key: r.merchantKey || normalizeMerchantKey(r.merchant),
          })),
          skipped_count: upiRows.length - selected.length,
          needs_review_count: unresolvedCount,
          save_merchant_mappings: rememberMappings,
        }),
      });
      if (!res.ok) {
        setErrorMsg(t("import.commitFailedError"));
        return;
      }
      const data = (await res.json()) as {
        batch: ImportBatchSummary | null;
        added: number;
        skipped: number;
        needsReview: number;
      };
      setProgressState({
        title: t("motion.progressTitle"),
        percent: 80,
        steps: [
          { id: "save", label: t("motion.stepSavingEntries"), status: "done" },
          { id: "totals", label: t("motion.stepCalculatingTotals"), status: "active" },
        ],
      });
      setCommitBanner({
        batchId: data.batch?.id ?? null,
        added: data.added,
        skipped: data.skipped,
        needsReview: data.needsReview,
      });
      setUpiRows([]);
      setUpiText("");
      await Promise.all([loadImportMeta(), workspace.reload(), refreshSyncState()]);
      if (data.added > 0) {
        const next = claimNextUncelebratedMilestone(userId, [
          {
            kind: "import_success",
            batchId: data.batch?.id ?? `upi-${todayDate}-${data.added}`,
            count: data.added,
          },
        ]);
        if (next) setActiveCelebration(next);
      }
    } finally {
      setProgressState(null);
      setBusy(false);
    }
  };

  const handleSpreadsheetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErrorMsg(null);
    setCommitBanner(null);

    const check = validateImportSpreadsheetFile({ name: file.name, size: file.size });
    if (!check.ok) {
      setErrorMsg(
        check.code === "too_large"
          ? t("import.fileTooLargeError")
          : check.code === "empty"
            ? t("import.fileEmptyError")
            : t("import.sheetInvalidFileError")
      );
      return;
    }

    setBusy(true);
    setProgressState({
      title: t("motion.progressTitle"),
      percent: 25,
      steps: [
        { id: "read", label: t("motion.stepReadingFile"), status: "active" },
        { id: "match", label: t("motion.stepMatchingCategories"), status: "pending" },
        { id: "dup", label: t("motion.stepCheckingDuplicates"), status: "pending" },
      ],
    });
    try {
      const buf = await file.arrayBuffer();
      setProgressState({
        title: t("motion.progressTitle"),
        percent: 60,
        steps: [
          { id: "read", label: t("motion.stepReadingFile"), status: "done" },
          { id: "match", label: t("motion.stepMatchingCategories"), status: "active" },
          { id: "dup", label: t("motion.stepCheckingDuplicates"), status: "pending" },
        ],
      });
      const parsed = await parseExcelOrCsvArrayBuffer({
        fileName: file.name,
        byteLength: file.size,
        buffer: buf,
      });
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setErrorMsg(t("import.emptySheetError"));
        return;
      }
      setProgressState({
        title: t("motion.progressTitle"),
        percent: 90,
        steps: [
          { id: "read", label: t("motion.stepReadingFile"), status: "done" },
          { id: "match", label: t("motion.stepMatchingCategories"), status: "done" },
          { id: "dup", label: t("motion.stepCheckingDuplicates"), status: "active" },
        ],
      });
      setSheetFileName(file.name);
      setRawTable(parsed);
      setColMapping(detectDefaultColumnMapping(parsed.headers));
      setRowOverrides(new Map());
      setSheetViewTab("all");
    } catch {
      setErrorMsg(t("import.sheetParseError"));
    } finally {
      setProgressState(null);
      setBusy(false);
    }
  };

  const preparedSheet = React.useMemo(() => {
    if (!rawTable) return null;
    return prepareTabularImportRows({
      rows: rawTable.rows,
      mapping: colMapping,
      dateFormat,
      existingTransactions: workspace.transactions,
      categories,
      merchantMappings: mappings,
      defaultCurrency: currency,
      locale,
    });
  }, [
    rawTable,
    colMapping,
    dateFormat,
    workspace.transactions,
    categories,
    mappings,
    currency,
    locale,
  ]);

  const editableSheetRows = React.useMemo(() => {
    if (!preparedSheet)
      return {
        active: [] as EditableSpreadsheetRow[],
        duplicates: [] as PreparedTabularRow[],
      };
    const combined = [...preparedSheet.ready, ...preparedSheet.needsReview].sort(
      (a, b) => a.rowIndex - b.rowIndex
    );
    const active: EditableSpreadsheetRow[] = combined.map((row) => {
      const ov = rowOverrides.get(row.rowIndex);
      const txDate = ov?.txDate ?? row.txDate ?? "";
      const amount = ov?.amount ?? row.amount ?? "";
      const resolvedDate = isoDateSchema.safeParse(txDate).success
        ? txDate
        : (parseDateWithFormat(txDate, dateFormat) ?? "");
      let amountValid = false;
      if (positiveMoneySchema.safeParse(amount).success) {
        try {
          amountValid = parseDecimalMoneyToMinor(amount, currency) > BigInt(0);
        } catch {
          amountValid = false;
        }
      }
      const reason: EditableSpreadsheetRow["reason"] = !resolvedDate
        ? "missing_or_invalid_date"
        : !amountValid
          ? "missing_or_invalid_amount"
          : null;

      return {
        rowIndex: row.rowIndex,
        txDate: resolvedDate || txDate,
        amount,
        type: ov?.type ?? row.type,
        item: ov?.item ?? row.item,
        note: ov?.note ?? row.note ?? "",
        categoryId: ov?.categoryId !== undefined ? ov.categoryId : row.categoryId,
        merchantKey: row.merchantKey,
        included: ov?.included ?? reason === null,
        reason,
      };
    });
    return { active, duplicates: preparedSheet.duplicates };
  }, [preparedSheet, rowOverrides, dateFormat, currency]);

  const sheetReadyRows = React.useMemo(
    () =>
      editableSheetRows.active.filter(
        (r) =>
          r.included &&
          r.reason === null &&
          isoDateSchema.safeParse(r.txDate).success &&
          positiveMoneySchema.safeParse(r.amount).success
      ),
    [editableSheetRows.active]
  );
  const sheetNeedsReviewRows = React.useMemo(
    () => editableSheetRows.active.filter((r) => r.reason !== null),
    [editableSheetRows.active]
  );

  const patchSheetOverride = (
    rowIndex: number,
    patch: Partial<EditableSpreadsheetRow>
  ) => {
    setRowOverrides((prev) => {
      const next = new Map(prev);
      const cur = next.get(rowIndex) ?? {};
      next.set(rowIndex, { ...cur, ...patch });
      return next;
    });
  };

  const handleCommitSheetRows = async () => {
    setErrorMsg(null);
    if (sheetReadyRows.length === 0) {
      setErrorMsg(t("import.noReadyRowsError"));
      return;
    }

    setBusy(true);
    setProgressState({
      title: t("motion.progressTitle"),
      percent: 30,
      steps: [
        { id: "save", label: t("motion.stepSavingEntries"), status: "active" },
        { id: "totals", label: t("motion.stepCalculatingTotals"), status: "pending" },
      ],
    });
    try {
      const res = await fetch("/api/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "excel_csv",
          file_name: sheetFileName,
          rows: sheetReadyRows.map((r) => ({
            tx_date: r.txDate,
            amount: r.amount,
            type: r.type,
            item: r.item.trim() || "Imported entry",
            note: r.note.trim() || null,
            category_id: r.categoryId,
            need_want: null,
            merchant_key: r.merchantKey || normalizeMerchantKey(r.item),
          })),
          skipped_count: editableSheetRows.duplicates.length,
          needs_review_count: sheetNeedsReviewRows.length,
          save_merchant_mappings: rememberMappings,
        }),
      });
      if (!res.ok) {
        setErrorMsg(t("import.commitFailedError"));
        return;
      }
      const data = (await res.json()) as {
        batch: ImportBatchSummary | null;
        added: number;
        skipped: number;
        needsReview: number;
      };
      setProgressState({
        title: t("motion.progressTitle"),
        percent: 80,
        steps: [
          { id: "save", label: t("motion.stepSavingEntries"), status: "done" },
          { id: "totals", label: t("motion.stepCalculatingTotals"), status: "active" },
        ],
      });
      setCommitBanner({
        batchId: data.batch?.id ?? null,
        added: data.added,
        skipped: data.skipped,
        needsReview: data.needsReview,
      });
      setRawTable(null);
      setSheetFileName(null);
      setRowOverrides(new Map());
      await Promise.all([loadImportMeta(), workspace.reload(), refreshSyncState()]);
      if (data.added > 0) {
        const next = claimNextUncelebratedMilestone(userId, [
          {
            kind: "import_success",
            batchId: data.batch?.id ?? `sheet-${todayDate}-${data.added}`,
            count: data.added,
          },
        ]);
        if (next) setActiveCelebration(next);
      }
    } finally {
      setProgressState(null);
      setBusy(false);
    }
  };

  const handleUndoBatch = async (batchId: string) => {
    setErrorMsg(null);
    setUndoToast(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/import/undo/${batchId}`, { method: "POST" });
      if (!res.ok) {
        setErrorMsg(t("import.undoFailedError"));
        return;
      }
      const body = (await res.json()) as { undoneCount?: number };
      setUndoToast(t("import.undoSuccess", { count: body.undoneCount ?? 0 }));
      setCommitBanner(null);
      await Promise.all([loadImportMeta(), workspace.reload(), refreshSyncState()]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={timezone}
      serverPalette={settings?.palette ?? null}
    >
      <div className="space-y-4 pb-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Link
              href="/history"
              className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>{t("import.backToHistory")}</span>
            </Link>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              {t("import.title")}
            </h1>
            <p className="text-xs text-muted-foreground">{t("import.subtitle")}</p>
          </div>
        </div>

        {/* Manual upload / privacy guarantee banner */}
        <div className="flex items-start gap-2.5 rounded-2xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
          <ShieldCheck
            className="mt-0.5 size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <span>{t("import.privacyNotice")}</span>
        </div>

        {!isOnline && (
          <p
            role="status"
            className="rounded-2xl border border-border bg-warning-muted px-4 py-2.5 text-xs font-medium text-warning"
          >
            {t("import.offlineNotice")}
          </p>
        )}

        {errorMsg && (
          <p
            role="alert"
            className="rounded-2xl border border-destructive/40 bg-expense-muted px-4 py-3 text-xs font-semibold text-expense"
          >
            {errorMsg}
          </p>
        )}

        {undoToast && (
          <p
            role="status"
            className="rounded-2xl border border-primary/30 bg-accent px-4 py-3 text-xs font-medium text-accent-foreground"
          >
            {undoToast}
          </p>
        )}

        {progressState && (
          <LazyHonestProgressBar
            title={progressState.title}
            steps={progressState.steps}
            percent={progressState.percent}
          />
        )}

        {activeCelebration && (
          <LazyMilestoneCelebration
            milestone={activeCelebration}
            onDismiss={() => setActiveCelebration(null)}
          />
        )}

        {commitBanner && (
          <div
            role="status"
            className="card-gold-surface flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-card p-4"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 size-5 shrink-0 text-income"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-semibold">{t("import.completeTitle")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("import.summaryResult", {
                    added: commitBanner.added,
                    skipped: commitBanner.skipped,
                    needsReview: commitBanner.needsReview,
                  })}
                </p>
              </div>
            </div>
            {commitBanner.batchId && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUndoBatch(commitBanner.batchId!)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold hover:bg-muted disabled:opacity-60"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>{t("import.undoThisImport")}</span>
              </button>
            )}
          </div>
        )}

        {/* Active 24h Undo Batches */}
        {activeBatches.length > 0 && !commitBanner && (
          <div className="rounded-2xl border border-border bg-card px-4 py-3 space-y-2">
            <p className="text-xs font-semibold">{t("import.recentImportsTitle")}</p>
            <ul className="space-y-2">
              {activeBatches.slice(0, 3).map((b) => (
                <li
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/70 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-medium">
                      {b.file_name || t(`import.sources.${b.source}`)}
                    </span>
                    <span className="ml-2 text-muted-foreground">
                      {t("import.summaryResult", {
                        added: b.added_count,
                        skipped: b.skipped_count,
                        needsReview: b.needs_review_count,
                      })}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleUndoBatch(b.id)}
                    className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-3 text-xs font-semibold hover:bg-muted"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>{t("import.undoThisImport")}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Mode Tabs */}
        <div
          role="tablist"
          aria-label={t("import.modesLabel")}
          className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-muted/50 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "upi_bank"}
            onClick={() => {
              setActiveTab("upi_bank");
              setErrorMsg(null);
            }}
            className={cn(
              "min-h-11 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors",
              activeTab === "upi_bank"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {t("import.tabs.upiBank")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "excel_csv"}
            onClick={() => {
              setActiveTab("excel_csv");
              setErrorMsg(null);
            }}
            className={cn(
              "min-h-11 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors",
              activeTab === "excel_csv"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {t("import.tabs.excelCsv")}
          </button>
        </div>

        {/* TAB 1: UPI & BANK HISTORY */}
        {activeTab === "upi_bank" && (
          <div className="space-y-4">
            <section className="card-gold-surface space-y-3 rounded-3xl bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">{t("import.upiTitle")}</h2>
                  <p className="text-xs text-muted-foreground">
                    {t("import.upiSubtitle")}
                  </p>
                </div>
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold hover:bg-muted">
                  <Upload className="size-4 text-primary" aria-hidden="true" />
                  <span>{t("import.uploadTxtCsvButton")}</span>
                  <input
                    type="file"
                    accept=".csv,.txt,text/csv,text/plain"
                    onChange={(e) => void handleUpiTextFileUpload(e)}
                    className="sr-only"
                  />
                </label>
              </div>

              <label
                htmlFor="upi-history-textarea"
                className="block text-xs font-medium text-muted-foreground"
              >
                {t("import.pasteLabel")}
              </label>
              <textarea
                id="upi-history-textarea"
                rows={5}
                value={upiText}
                onChange={(e) => setUpiText(e.target.value)}
                placeholder={t("import.pastePlaceholder")}
                className="w-full rounded-2xl border border-input bg-background p-3 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={rememberMappings}
                    onChange={(e) => setRememberMappings(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  <span>{t("import.rememberMerchantLabel")}</span>
                </label>

                <button
                  type="button"
                  onClick={() => handleParseUpiText()}
                  className={`${
                    upiRows.length > 0 ? "btn-brand-primary" : "btn-gold-gradient"
                  } min-h-11 cursor-pointer rounded-xl px-5 text-xs font-bold`}
                >
                  {t("import.parseRowsButton")}
                </button>
              </div>
            </section>

            {upiRows.length > 0 && (
              <section className="card-gold-surface space-y-3 rounded-3xl bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">
                      {t("import.reviewTitle")}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {t("import.reviewCount", {
                        ready: upiRows.filter((r) => r.accepted && r.status === "ready")
                          .length,
                        review: upiRows.filter((r) => r.status === "needs_review")
                          .length,
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy || !isOnline}
                    onClick={() => void handleCommitUpiRows()}
                    className="btn-gold-gradient inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                  >
                    {busy && (
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {t("import.commitButton", {
                        count: upiRows.filter(
                          (r) =>
                            r.accepted &&
                            r.txDate &&
                            r.amount &&
                            isoDateSchema.safeParse(r.txDate).success &&
                            positiveMoneySchema.safeParse(r.amount).success
                        ).length,
                      })}
                    </span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {upiRows.map((row) => (
                    <div
                      key={row.rowIndex}
                      className={cn(
                        "rounded-2xl border p-3 space-y-2.5 text-xs",
                        row.status === "needs_review"
                          ? "border-warning/60 bg-warning-muted/30"
                          : row.accepted
                            ? "border-border bg-background/60"
                            : "border-border/50 bg-muted/40 opacity-65"
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex cursor-pointer items-center gap-2 font-semibold">
                          <input
                            type="checkbox"
                            checked={row.accepted}
                            onChange={(e) =>
                              updateUpiRow(row.rowIndex, { accepted: e.target.checked })
                            }
                            className="size-4 accent-primary"
                          />
                          <span>#{row.rowIndex}</span>
                        </label>

                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                            row.status === "needs_review"
                              ? "bg-warning-muted text-warning"
                              : "bg-income-muted text-income"
                          )}
                        >
                          {row.status === "needs_review"
                            ? t("import.statusNeedsReview")
                            : t("import.statusReady")}
                        </span>
                      </div>

                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {row.rawLine}
                      </p>

                      <div className="grid gap-2 sm:grid-cols-5">
                        <input
                          type="date"
                          aria-label={t("add.dateLabel")}
                          value={row.txDate ?? ""}
                          onChange={(e) =>
                            updateUpiRow(row.rowIndex, {
                              txDate: e.target.value || null,
                            })
                          }
                          className="h-10 rounded-xl border border-input bg-card px-2.5 text-xs"
                        />
                        <input
                          type="text"
                          aria-label={t("add.itemLabel")}
                          value={row.merchant}
                          onChange={(e) =>
                            updateUpiRow(row.rowIndex, {
                              merchant: e.target.value,
                              merchantKey: normalizeMerchantKey(e.target.value),
                            })
                          }
                          className="h-10 rounded-xl border border-input bg-card px-2.5 text-xs"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={t("add.amountLabel")}
                          value={row.amount ?? ""}
                          placeholder="0.00"
                          onChange={(e) =>
                            updateUpiRow(row.rowIndex, {
                              amount: e.target.value || null,
                            })
                          }
                          className="h-10 rounded-xl border border-input bg-card px-2.5 font-mono text-xs"
                        />
                        <select
                          aria-label={t("import.typeLabel")}
                          value={row.type}
                          onChange={(e) =>
                            updateUpiRow(row.rowIndex, {
                              type: e.target.value as "income" | "expense",
                            })
                          }
                          className="h-10 rounded-xl border border-input bg-card px-2 text-xs"
                        >
                          <option value="expense">{t("add.expense")}</option>
                          <option value="income">{t("add.income")}</option>
                        </select>
                        <select
                          aria-label={t("add.categoryLabel")}
                          value={row.categoryId ?? ""}
                          onChange={(e) =>
                            updateUpiRow(row.rowIndex, {
                              categoryId: e.target.value || null,
                            })
                          }
                          className="h-10 rounded-xl border border-input bg-card px-2 text-xs"
                        >
                          <option value="">{t("categories.others")}</option>
                          {categories
                            .filter((c) => !c.is_hidden && c.type === row.type)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {resolveCategoryLabel(c, locale)}
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 2: EXCEL & CSV IMPORT */}
        {activeTab === "excel_csv" && (
          <div className="space-y-4">
            <section className="card-gold-surface space-y-3 rounded-3xl bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">{t("import.sheetTitle")}</h2>
                  <p className="text-xs text-muted-foreground">
                    {t("import.sheetSubtitle")}
                  </p>
                </div>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <FileSpreadsheet className="size-4" aria-hidden="true" />
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <label
                  className={`${
                    sheetReadyRows.length > 0
                      ? "btn-brand-primary"
                      : "btn-gold-gradient"
                  } inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-bold`}
                >
                  <Upload className="size-4" aria-hidden="true" />
                  <span>{t("import.chooseSpreadsheetButton")}</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={(e) => void handleSpreadsheetUpload(e)}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={() =>
                    triggerDownloadBlob(
                      buildImportTemplateCsv(),
                      "text/csv;charset=utf-8",
                      "moneymate-import-template.csv"
                    )
                  }
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-medium hover:bg-muted"
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  <span>{t("import.downloadCsvTemplate")}</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const buf = await buildImportTemplateXlsx();
                    triggerDownloadBlob(
                      buf,
                      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                      "moneymate-import-template.xlsx"
                    );
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-medium hover:bg-muted"
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  <span>{t("import.downloadXlsxTemplate")}</span>
                </button>
              </div>
            </section>

            {rawTable && (
              <section className="card-gold-surface space-y-4 rounded-3xl bg-card p-4 sm:p-5">
                <div>
                  <h2 className="text-base font-semibold">
                    {t("import.mappingTitle", { file: sheetFileName ?? "" })}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {t("import.mappingSubtitle")}
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="map-date-col"
                      className="mb-1 block text-xs font-medium text-muted-foreground"
                    >
                      {t("import.mapDateCol")}
                    </label>
                    <select
                      id="map-date-col"
                      value={colMapping.dateCol}
                      onChange={(e) =>
                        setColMapping((p) => ({ ...p, dateCol: e.target.value }))
                      }
                      className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-xs"
                    >
                      <option value="">{t("import.unmappedOption")}</option>
                      {rawTable.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="map-item-col"
                      className="mb-1 block text-xs font-medium text-muted-foreground"
                    >
                      {t("import.mapItemCol")}
                    </label>
                    <select
                      id="map-item-col"
                      value={colMapping.itemCol}
                      onChange={(e) =>
                        setColMapping((p) => ({ ...p, itemCol: e.target.value }))
                      }
                      className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-xs"
                    >
                      <option value="">{t("import.unmappedOption")}</option>
                      {rawTable.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="map-amount-col"
                      className="mb-1 block text-xs font-medium text-muted-foreground"
                    >
                      {t("import.mapAmountCol")}
                    </label>
                    <select
                      id="map-amount-col"
                      value={colMapping.amountCol}
                      onChange={(e) =>
                        setColMapping((p) => ({ ...p, amountCol: e.target.value }))
                      }
                      className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-xs"
                    >
                      <option value="">{t("import.unmappedOption")}</option>
                      {rawTable.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="map-type-col"
                      className="mb-1 block text-xs font-medium text-muted-foreground"
                    >
                      {t("import.mapTypeCol")}
                    </label>
                    <select
                      id="map-type-col"
                      value={colMapping.typeCol}
                      onChange={(e) =>
                        setColMapping((p) => ({ ...p, typeCol: e.target.value }))
                      }
                      className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-xs"
                    >
                      <option value="">{t("import.unmappedOption")}</option>
                      {rawTable.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="map-cat-col"
                      className="mb-1 block text-xs font-medium text-muted-foreground"
                    >
                      {t("import.mapCategoryCol")}
                    </label>
                    <select
                      id="map-cat-col"
                      value={colMapping.categoryCol}
                      onChange={(e) =>
                        setColMapping((p) => ({ ...p, categoryCol: e.target.value }))
                      }
                      className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-xs"
                    >
                      <option value="">{t("import.unmappedOption")}</option>
                      {rawTable.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="map-date-format"
                      className="mb-1 block text-xs font-medium text-muted-foreground"
                    >
                      {t("import.dateFormatLabel")}
                    </label>
                    <select
                      id="map-date-format"
                      value={dateFormat}
                      onChange={(e) =>
                        setDateFormat(e.target.value as ImportDateFormat)
                      }
                      className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-xs"
                    >
                      <option value="auto">{t("import.dateFormats.auto")}</option>
                      <option value="dmy">{t("import.dateFormats.dmy")}</option>
                      <option value="ymd">{t("import.dateFormats.ymd")}</option>
                      <option value="mdy">{t("import.dateFormats.mdy")}</option>
                    </select>
                  </div>
                </div>

                {/* Status filter + summary */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setSheetViewTab("all")}
                      className={cn(
                        "min-h-9 cursor-pointer rounded-xl px-3 font-medium",
                        sheetViewTab === "all"
                          ? "bg-accent text-accent-foreground"
                          : "border border-border bg-background text-muted-foreground"
                      )}
                    >
                      {t("import.readyBadge", { count: sheetReadyRows.length })}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSheetViewTab("needs_review")}
                      className={cn(
                        "min-h-9 cursor-pointer rounded-xl px-3 font-medium",
                        sheetViewTab === "needs_review"
                          ? "bg-warning-muted text-warning"
                          : "border border-border bg-background text-muted-foreground"
                      )}
                    >
                      {t("import.needsReviewBadge", {
                        count: sheetNeedsReviewRows.length,
                      })}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSheetViewTab("duplicates")}
                      className={cn(
                        "min-h-9 cursor-pointer rounded-xl px-3 font-medium",
                        sheetViewTab === "duplicates"
                          ? "bg-muted text-foreground"
                          : "border border-border bg-background text-muted-foreground"
                      )}
                    >
                      {t("import.duplicatesBadge", {
                        count: editableSheetRows.duplicates.length,
                      })}
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busy || !isOnline || sheetReadyRows.length === 0}
                    onClick={() => void handleCommitSheetRows()}
                    className="btn-gold-gradient inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                  >
                    {busy && (
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {t("import.commitButton", { count: sheetReadyRows.length })}
                    </span>
                  </button>
                </div>

                {sheetViewTab === "duplicates" ? (
                  <div className="space-y-2">
                    {editableSheetRows.duplicates.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {t("import.noDuplicatesHint")}
                      </p>
                    ) : (
                      editableSheetRows.duplicates.map((dup) => (
                        <div
                          key={dup.rowIndex}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs"
                        >
                          <span className="truncate font-medium">
                            #{dup.rowIndex} · {dup.item} ({dup.txDate})
                          </span>
                          <span className="font-mono">
                            {dup.amount
                              ? formatCurrency(dup.amount, {
                                  currency,
                                  numberFormat,
                                  locale,
                                })
                              : "-"}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[28rem] overflow-y-auto pr-1">
                    {(sheetViewTab === "needs_review"
                      ? sheetNeedsReviewRows
                      : editableSheetRows.active
                    )
                      .slice(0, 120)
                      .map((row) => (
                        <div
                          key={row.rowIndex}
                          className={cn(
                            "rounded-2xl border p-3 space-y-2 text-xs",
                            row.reason
                              ? "border-warning/60 bg-warning-muted/25"
                              : "border-border bg-background/70"
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="flex cursor-pointer items-center gap-2 font-semibold">
                              <input
                                type="checkbox"
                                checked={row.included && row.reason === null}
                                disabled={row.reason !== null}
                                onChange={(e) =>
                                  patchSheetOverride(row.rowIndex, {
                                    included: e.target.checked,
                                  })
                                }
                                className="size-4 accent-primary"
                              />
                              <span>#{row.rowIndex}</span>
                            </label>
                            {row.reason && (
                              <span className="rounded-full bg-warning-muted px-2.5 py-0.5 text-[11px] font-semibold text-warning">
                                {row.reason === "missing_or_invalid_date"
                                  ? t("import.reasonInvalidDate")
                                  : t("import.reasonInvalidAmount")}
                              </span>
                            )}
                          </div>

                          <div className="grid gap-2 sm:grid-cols-5">
                            <input
                              type="date"
                              value={row.txDate}
                              onChange={(e) =>
                                patchSheetOverride(row.rowIndex, {
                                  txDate: e.target.value,
                                  included: true,
                                })
                              }
                              aria-label={t("add.dateLabel")}
                              className="h-10 rounded-xl border border-input bg-card px-2.5 text-xs"
                            />
                            <input
                              type="text"
                              value={row.item}
                              onChange={(e) =>
                                patchSheetOverride(row.rowIndex, {
                                  item: e.target.value,
                                })
                              }
                              aria-label={t("add.itemLabel")}
                              className="h-10 rounded-xl border border-input bg-card px-2.5 text-xs"
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.amount}
                              placeholder="0.00"
                              onChange={(e) =>
                                patchSheetOverride(row.rowIndex, {
                                  amount: e.target.value,
                                  included: true,
                                })
                              }
                              aria-label={t("add.amountLabel")}
                              className="h-10 rounded-xl border border-input bg-card px-2.5 font-mono text-xs"
                            />
                            <select
                              value={row.type}
                              onChange={(e) =>
                                patchSheetOverride(row.rowIndex, {
                                  type: e.target.value as "income" | "expense",
                                })
                              }
                              aria-label={t("import.typeLabel")}
                              className="h-10 rounded-xl border border-input bg-card px-2 text-xs"
                            >
                              <option value="expense">{t("add.expense")}</option>
                              <option value="income">{t("add.income")}</option>
                            </select>
                            <select
                              value={row.categoryId ?? ""}
                              onChange={(e) =>
                                patchSheetOverride(row.rowIndex, {
                                  categoryId: e.target.value || null,
                                })
                              }
                              aria-label={t("add.categoryLabel")}
                              className="h-10 rounded-xl border border-input bg-card px-2 text-xs"
                            >
                              <option value="">{t("categories.others")}</option>
                              {categories
                                .filter((c) => !c.is_hidden && c.type === row.type)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {resolveCategoryLabel(c, locale)}
                                  </option>
                                ))}
                            </select>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
