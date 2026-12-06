"use client";

import * as React from "react";
import {
  LoaderCircle,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Pencil,
} from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { formatCurrency } from "@/lib/format/currency";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import type { RecurringRuleRow } from "@/lib/recurring/processor";
import type { RecurringFrequency } from "@/lib/recurring/schedule";
import type { LocalSettings } from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { recurringRuleCreateSchema } from "@/lib/validation/phase1";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";

export function RecurringClient({
  userId,
  userEmail,
  initialSettings,
}: {
  userId: string;
  userEmail: string | null;
  initialSettings: LocalSettings | null;
}) {
  const workspace = useWorkspaceData(userId, initialSettings);

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      timezone={workspace.settings?.timezone ?? initialSettings?.timezone ?? null}
      serverPalette={workspace.settings?.palette ?? initialSettings?.palette ?? null}
    >
      <RecurringBody workspace={workspace} />
    </AppShell>
  );
}

function RecurringBody({
  workspace,
}: {
  workspace: ReturnType<typeof useWorkspaceData>;
}) {
  const { locale, t } = useI18n();
  const timezone = workspace.settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = workspace.settings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = workspace.settings?.number_format ?? "auto";
  const todayDate = React.useMemo(
    () => getLocalDateKeyInTimezone(new Date(), timezone),
    [timezone]
  );

  const [showForm, setShowForm] = React.useState(false);
  const [editingRuleId, setEditingRuleId] = React.useState<string | null>(null);
  const [type, setType] = React.useState<"expense" | "income">("expense");
  const [amount, setAmount] = React.useState("");
  const [categoryId, setCategoryId] = React.useState<string | null>(null);
  const [item, setItem] = React.useState("");
  const [note, setNote] = React.useState("");
  const [frequency, setFrequency] = React.useState<RecurringFrequency>("monthly");
  const [dayOfMonth, setDayOfMonth] = React.useState("1");
  const [startDate, setStartDate] = React.useState(todayDate);
  const [endDate, setEndDate] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);

  const categoryMap = React.useMemo(
    () => new Map(workspace.categories.map((c) => [c.id, c])),
    [workspace.categories]
  );

  const openNewForm = () => {
    setEditingRuleId(null);
    setType("expense");
    setAmount("");
    setCategoryId(
      workspace.categories.find((c) => !c.is_hidden && c.type === "expense")?.id ?? null
    );
    setItem("");
    setNote("");
    setFrequency("monthly");
    setDayOfMonth(String(Number(todayDate.split("-")[2])));
    setStartDate(todayDate);
    setEndDate("");
    setErrorMsg(null);
    setShowForm(true);
  };

  const openEditForm = (rule: RecurringRuleRow) => {
    setEditingRuleId(rule.id);
    setType(rule.type);
    setAmount(String(rule.amount));
    setCategoryId(rule.category_id);
    setItem(rule.item ?? "");
    setNote(rule.note ?? "");
    setFrequency(rule.frequency);
    setDayOfMonth(String(rule.day_of_month ?? Number(rule.start_date.split("-")[2])));
    setStartDate(rule.start_date);
    setEndDate(rule.end_date ?? "");
    setErrorMsg(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsed = recurringRuleCreateSchema.safeParse({
      type,
      amount,
      category_id: categoryId,
      item: item.trim() || null,
      note: note.trim() || null,
      frequency,
      day_of_month: frequency === "monthly" ? Number(dayOfMonth) : null,
      start_date: startDate,
      end_date: endDate.trim() || null,
    });

    if (!parsed.success) {
      setErrorMsg(t(parsed.error.issues[0]?.message ?? "recurring.saveError"));
      return;
    }

    setSaving(true);
    try {
      const url = editingRuleId ? `/api/recurring/${editingRuleId}` : "/api/recurring";
      const method = editingRuleId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (!res.ok) {
        setErrorMsg(t("recurring.saveError"));
        return;
      }

      const body = (await res.json()) as { rule: RecurringRuleRow };
      if (editingRuleId) {
        workspace.setRecurringRules((prev) =>
          prev.map((r) => (r.id === body.rule.id ? body.rule : r))
        );
      } else {
        workspace.setRecurringRules((prev) => [body.rule, ...prev]);
      }
      setShowForm(false);
      await workspace.reload();
    } catch {
      setErrorMsg(t("recurring.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePause = async (rule: RecurringRuleRow) => {
    const res = await fetch(`/api/recurring/${rule.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_paused: !rule.is_paused }),
    });
    if (res.ok) {
      const body = (await res.json()) as { rule: RecurringRuleRow };
      workspace.setRecurringRules((prev) =>
        prev.map((r) => (r.id === body.rule.id ? body.rule : r))
      );
    }
  };

  const handleDeleteRule = async (id: string) => {
    const res = await fetch(`/api/recurring/${id}`, { method: "DELETE" });
    if (res.ok) {
      workspace.setRecurringRules((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const handleRunDueNow = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/recurring/process", { method: "POST" });
      if (res.ok) {
        const body = (await res.json()) as { createdCount: number };
        setStatusMsg(t("recurring.generatedCount", { count: body.createdCount }));
        await workspace.reload();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {t("recurring.title")}
          </h1>
          <p className="text-xs text-muted-foreground">{t("recurring.subtitle")}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleRunDueNow()}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
          >
            <RefreshCw className="size-4 text-primary" aria-hidden="true" />
            <span>{t("recurring.runDueNow")}</span>
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="btn-gold-gradient inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>{t("recurring.newRule")}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <p
          role="status"
          className="rounded-2xl border border-primary/30 bg-accent px-4 py-3 text-xs font-medium text-accent-foreground"
        >
          {statusMsg}
        </p>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="card-gold-surface space-y-3 rounded-3xl bg-card p-4 sm:p-5"
        >
          <h2 className="text-base font-semibold">
            {editingRuleId ? t("recurring.editRule") : t("recurring.newRule")}
          </h2>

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

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-amount" className="mb-1 block text-xs font-medium">
                {t("add.amountLabel")}
              </label>
              <input
                id="rec-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
              />
            </div>

            <div>
              <label htmlFor="rec-cat" className="mb-1 block text-xs font-medium">
                {t("add.categoryLabel")}
              </label>
              <select
                id="rec-cat"
                value={categoryId ?? ""}
                onChange={(e) => setCategoryId(e.target.value || null)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                {workspace.categories
                  .filter((c) => !c.is_hidden && c.type === type)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {resolveCategoryLabel(c, locale)}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-freq" className="mb-1 block text-xs font-medium">
                {t("recurring.frequencyLabel")}
              </label>
              <select
                id="rec-freq"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                {(["daily", "weekly", "monthly", "yearly"] as const).map((freq) => (
                  <option key={freq} value={freq}>
                    {t(`recurring.frequencies.${freq}`)}
                  </option>
                ))}
              </select>
            </div>

            {frequency === "monthly" && (
              <div>
                <label htmlFor="rec-dom" className="mb-1 block text-xs font-medium">
                  {t("recurring.dayOfMonthLabel")}
                </label>
                <input
                  id="rec-dom"
                  type="number"
                  min={1}
                  max={31}
                  value={dayOfMonth}
                  onChange={(e) => setDayOfMonth(e.target.value)}
                  className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
                />
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-start" className="mb-1 block text-xs font-medium">
                {t("recurring.startDateLabel")}
              </label>
              <input
                id="rec-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="rec-end" className="mb-1 block text-xs font-medium">
                {t("recurring.endDateLabel")}
              </label>
              <input
                id="rec-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={item}
              onChange={(e) => setItem(e.target.value)}
              placeholder={t("add.itemPlaceholder")}
              aria-label={t("add.itemLabel")}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("add.notePlaceholder")}
              aria-label={t("add.noteLabel")}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            />
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-expense">
              {errorMsg}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="btn-gold-gradient min-h-11 flex-1 cursor-pointer rounded-xl text-xs font-semibold disabled:opacity-60"
            >
              {saving ? t("common.saving") : t("common.save")}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-11 cursor-pointer rounded-xl border border-border px-4 text-xs font-medium"
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      )}

      {workspace.loading ? (
        <div className="flex min-h-40 items-center justify-center rounded-3xl border border-border bg-card p-6">
          <LoaderCircle
            className="size-6 text-primary motion-safe:animate-spin"
            aria-hidden="true"
          />
        </div>
      ) : workspace.recurringRules.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/70 p-6 text-center">
          <p className="text-sm font-semibold">{t("recurring.emptyTitle")}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("recurring.emptyBody")}
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {workspace.recurringRules.map((rule) => {
            const cat = rule.category_id
              ? categoryMap.get(rule.category_id)
              : undefined;
            const catLabel = cat
              ? resolveCategoryLabel(cat, locale)
              : t("categories.others");
            const title = rule.item || catLabel;
            return (
              <li
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold">{title}</p>
                    <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium">
                      {t(`recurring.frequencies.${rule.frequency}`)}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        rule.is_paused
                          ? "bg-warning-muted text-warning"
                          : "bg-accent text-accent-foreground"
                      }`}
                    >
                      {rule.is_paused
                        ? t("recurring.pausedBadge")
                        : t("recurring.activeBadge")}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-muted-foreground tabular-nums">
                    {formatCurrency(String(rule.amount), {
                      currency: rule.currency || currency,
                      numberFormat,
                      locale,
                    })}{" "}
                    ·{" "}
                    {rule.next_run_date
                      ? t("recurring.nextRun", { date: rule.next_run_date })
                      : t("recurring.ended")}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={
                      rule.is_paused ? t("recurring.resume") : t("recurring.pause")
                    }
                    onClick={() => void handleTogglePause(rule)}
                    className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border hover:bg-muted"
                  >
                    {rule.is_paused ? (
                      <Play className="size-4 text-primary" aria-hidden="true" />
                    ) : (
                      <Pause className="size-4" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`${t("common.edit")} ${title}`}
                    onClick={() => openEditForm(rule)}
                    className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border hover:bg-muted"
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`${t("common.delete")} ${title}`}
                    onClick={() => void handleDeleteRule(rule.id)}
                    className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border text-expense hover:bg-expense-muted"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
