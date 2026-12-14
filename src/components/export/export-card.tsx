"use client";

import * as React from "react";
import { Download, FileSpreadsheet, FileText, LoaderCircle } from "lucide-react";
import type { ProgressStepItem } from "@/components/motion/honest-progress";
import { LazyHonestProgressBar } from "@/components/motion/lazy-celebration";
import {
  buildExportReportSummary,
  generateExportExcelBuffer,
  generateExportPdfBuffer,
} from "@/lib/export/reports";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";
import { daysInMonth } from "@/lib/recurring/schedule";
import { useI18n } from "@/components/providers/i18n-provider";
import { cn } from "@/lib/utils";

function triggerFileDownload(buffer: ArrayBuffer, mimeType: string, filename: string) {
  const blob = new Blob([buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportCard({
  transactions,
  categories,
  currency,
  numberFormat,
  todayDate,
}: {
  transactions: LocalTransaction[];
  categories: LocalCategory[];
  currency: string;
  numberFormat: NumberFormatMode;
  todayDate: string;
}) {
  const { locale, t } = useI18n();
  const [rangeMode, setRangeMode] = React.useState<"month" | "custom">("month");
  const [selectedMonth, setSelectedMonth] = React.useState(todayDate.slice(0, 7));
  const [customStart, setCustomStart] = React.useState(`${todayDate.slice(0, 7)}-01`);
  const [customEnd, setCustomEnd] = React.useState(todayDate);
  const [exporting, setExporting] = React.useState<"xlsx" | "pdf" | null>(null);
  const [exportProgress, setExportProgress] = React.useState<{
    title: string;
    percent: number;
    steps: ProgressStepItem[];
  } | null>(null);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const resolvedBounds = React.useMemo(() => {
    if (rangeMode === "month") {
      const [yStr, mStr] = selectedMonth.split("-");
      const y = Number(yStr);
      const m = Number(mStr);
      if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) {
        return { startDate: "", endDate: "", valid: false };
      }
      const startDate = `${selectedMonth}-01`;
      const endDate = `${selectedMonth}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
      return { startDate, endDate, valid: true };
    }
    const valid = Boolean(customStart && customEnd && customEnd >= customStart);
    return { startDate: customStart, endDate: customEnd, valid };
  }, [rangeMode, selectedMonth, customStart, customEnd]);

  const localReportPreview = React.useMemo(() => {
    if (!resolvedBounds.valid) return null;
    return buildExportReportSummary({
      transactions,
      categories,
      startDate: resolvedBounds.startDate,
      endDate: resolvedBounds.endDate,
      currency,
      locale,
      uncategorizedLabel: t("categories.others"),
    });
  }, [resolvedBounds, transactions, categories, currency, locale, t]);

  const loadFullTransactionsForRange = async (
    startDate: string,
    endDate: string
  ): Promise<LocalTransaction[]> => {
    const merged = new Map<string, LocalTransaction>();
    for (const tx of transactions) {
      if (!tx.deleted_at && tx.tx_date >= startDate && tx.tx_date <= endDate) {
        merged.set(tx.id, tx);
      }
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return Array.from(merged.values());
    }

    try {
      let offset = 0;
      let hasMore = true;
      let pages = 0;
      while (hasMore && pages < 40) {
        pages += 1;
        const qs = new URLSearchParams({
          startDate,
          endDate,
          limit: "100",
          offset: String(offset),
        });
        const res = await fetch(`/api/transactions?${qs.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) break;
        const data = (await res.json()) as {
          transactions?: LocalTransaction[];
          hasMore?: boolean;
        };
        const rows = data.transactions ?? [];
        for (const r of rows) {
          if (!r.deleted_at) merged.set(r.id, r);
        }
        hasMore = Boolean(data.hasMore) && rows.length > 0;
        offset += rows.length;
      }
    } catch {
      // Fall back to local cache gracefully if network fails
    }

    return Array.from(merged.values());
  };

  const handleExport = async (format: "xlsx" | "pdf") => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!resolvedBounds.valid) {
      setErrorMsg(t("validation.endDateBeforeStart"));
      return;
    }

    setExporting(format);
    const buildLabel =
      format === "xlsx" ? t("motion.stepBuildingExcel") : t("motion.stepBuildingPdf");
    const progressTitle =
      format === "xlsx" ? t("export.excelButton") : t("export.pdfButton");
    setExportProgress({
      title: progressTitle,
      percent: 20,
      steps: [
        { id: "read", label: t("motion.stepReadingData"), status: "active" },
        { id: "calc", label: t("motion.stepCalculatingTotals"), status: "pending" },
        { id: "build", label: buildLabel, status: "pending" },
      ],
    });
    try {
      const fullTxs = await loadFullTransactionsForRange(
        resolvedBounds.startDate,
        resolvedBounds.endDate
      );
      setExportProgress({
        title: progressTitle,
        percent: 50,
        steps: [
          { id: "read", label: t("motion.stepReadingData"), status: "done" },
          { id: "calc", label: t("motion.stepCalculatingTotals"), status: "active" },
          { id: "build", label: buildLabel, status: "pending" },
        ],
      });
      await Promise.resolve();
      const report = buildExportReportSummary({
        transactions: fullTxs,
        categories,
        startDate: resolvedBounds.startDate,
        endDate: resolvedBounds.endDate,
        currency,
        locale,
        uncategorizedLabel: t("categories.others"),
      });

      if (report.transactionCount === 0) {
        setErrorMsg(t("export.emptyRange"));
        return;
      }

      setExportProgress({
        title: progressTitle,
        percent: 78,
        steps: [
          { id: "read", label: t("motion.stepReadingData"), status: "done" },
          { id: "calc", label: t("motion.stepCalculatingTotals"), status: "done" },
          { id: "build", label: buildLabel, status: "active" },
        ],
      });

      const fileStem = `moneymate-${resolvedBounds.startDate}-to-${resolvedBounds.endDate}`;
      if (format === "xlsx") {
        const buffer = await generateExportExcelBuffer({
          report,
          categories,
          currency,
          numberFormat,
          locale,
          uncategorizedLabel: t("categories.others"),
        });
        triggerFileDownload(
          buffer,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          `${fileStem}.xlsx`
        );
      } else {
        const buffer = await generateExportPdfBuffer({
          report,
          categories,
          currency,
          numberFormat,
          locale,
          uncategorizedLabel: t("categories.others"),
        });
        triggerFileDownload(buffer, "application/pdf", `${fileStem}.pdf`);
      }

      setExportProgress({
        title: progressTitle,
        percent: 100,
        steps: [
          { id: "read", label: t("motion.stepReadingData"), status: "done" },
          { id: "calc", label: t("motion.stepCalculatingTotals"), status: "done" },
          { id: "build", label: buildLabel, status: "done" },
        ],
      });
      setStatusMsg(
        t("export.downloadedToast", {
          count: report.transactionCount,
          format: format.toUpperCase(),
        })
      );
    } catch {
      setErrorMsg(t("export.failedToast"));
    } finally {
      setExporting(null);
      setExportProgress(null);
    }
  };

  return (
    <section
      id="export"
      aria-labelledby="export-card-heading"
      className="card-gold-surface space-y-4 rounded-3xl bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="export-card-heading" className="text-base font-semibold">
            {t("export.title")}
          </h2>
          <p className="text-xs text-muted-foreground">{t("export.subtitle")}</p>
        </div>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          <Download className="size-4" aria-hidden="true" />
        </span>
      </div>

      {/* Mode Switch */}
      <div className="inline-grid w-full max-w-xs grid-cols-2 gap-1.5 rounded-2xl border border-border bg-muted/50 p-1">
        <button
          type="button"
          aria-pressed={rangeMode === "month"}
          onClick={() => {
            setRangeMode("month");
            setErrorMsg(null);
          }}
          className={cn(
            "min-h-10 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors",
            rangeMode === "month"
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {t("export.modeMonth")}
        </button>
        <button
          type="button"
          aria-pressed={rangeMode === "custom"}
          onClick={() => {
            setRangeMode("custom");
            setErrorMsg(null);
          }}
          className={cn(
            "min-h-10 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors",
            rangeMode === "custom"
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {t("export.modeCustom")}
        </button>
      </div>

      {rangeMode === "month" ? (
        <div className="max-w-xs">
          <label
            htmlFor="export-month-input"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            {t("export.monthLabel")}
          </label>
          <input
            id="export-month-input"
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="export-start-date"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              {t("history.startDate")}
            </label>
            <input
              id="export-start-date"
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div>
            <label
              htmlFor="export-end-date"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              {t("history.endDate")}
            </label>
            <input
              id="export-end-date"
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>
      )}

      {localReportPreview && (
        <div className="grid grid-cols-3 gap-2 rounded-2xl border border-border bg-muted/40 p-3 text-xs">
          <div>
            <p className="text-[11px] text-muted-foreground">{t("today.inLabel")}</p>
            <p className="font-mono font-semibold text-income tabular-nums">
              {formatCurrency(localReportPreview.totalIncome, {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">{t("today.outLabel")}</p>
            <p className="font-mono font-semibold text-expense tabular-nums">
              {formatCurrency(localReportPreview.totalExpense, {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">
              {t("export.entriesCountLabel", {
                count: localReportPreview.transactionCount,
              })}
            </p>
            <p className="font-mono font-semibold tabular-nums">
              {formatCurrency(localReportPreview.netBalance, {
                currency,
                numberFormat,
                locale,
              })}
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="text-xs font-medium text-expense">
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p
          role="status"
          className="rounded-xl border border-primary/30 bg-accent px-3 py-2 text-xs font-medium text-accent-foreground"
        >
          {statusMsg}
        </p>
      )}

      {exportProgress && (
        <LazyHonestProgressBar
          title={exportProgress.title}
          steps={exportProgress.steps}
          percent={exportProgress.percent}
          compact
        />
      )}

      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          disabled={exporting !== null}
          onClick={() => void handleExport("xlsx")}
          className="btn-brand-primary inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {exporting === "xlsx" ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <FileSpreadsheet className="size-4" aria-hidden="true" />
          )}
          <span>{t("export.excelButton")}</span>
        </button>

        <button
          type="button"
          disabled={exporting !== null}
          onClick={() => void handleExport("pdf")}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {exporting === "pdf" ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <FileText className="size-4 text-primary" aria-hidden="true" />
          )}
          <span>{t("export.pdfButton")}</span>
        </button>
      </div>
    </section>
  );
}
