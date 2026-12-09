"use client";

import * as React from "react";
import { CheckCircle2, Landmark, Percent, Plus, Receipt, Trash2 } from "lucide-react";
import { APP_CONFIG } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { computeDaysUntilDate, computeLoanSummary } from "@/lib/decisions/loans";
import type {
  BillDueRecord,
  DueRepeatRule,
  LoanRecord,
  LoanType,
  Phase4WorkspaceBundle,
} from "@/lib/decisions/types";
import { formatCurrency } from "@/lib/format/currency";
import { minorToDecimalString, parseDecimalMoneyToMinor } from "@/lib/money/amount";
import type {
  LocalCategory,
  LocalSettings,
  LocalSummaryCache,
  LocalTransaction,
} from "@/lib/offline/db";
import { useWorkspaceData } from "@/lib/offline/use-workspace-data";
import { useI18n } from "@/components/providers/i18n-provider";
import { AppShell } from "@/components/layout/app-shell";
import { WidgetCard } from "@/components/dashboard/shared-card-chrome";
import { cn } from "@/lib/utils";

const LOAN_TYPES: readonly LoanType[] = [
  "gold",
  "bank",
  "personal",
  "credit_card",
  "other",
] as const;

const REPEAT_RULES: readonly DueRepeatRule[] = [
  "none",
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
] as const;

export interface DuesClientProps {
  userId: string;
  userEmail: string | null;
  displayName?: string | null;
  initialSettings: LocalSettings | null;
  initialCategories?: LocalCategory[];
  initialSummaries?: LocalSummaryCache | null;
  initialDecisions?: Phase4WorkspaceBundle;
  initialTodayDate?: string;
}

export function DuesClient({
  userId,
  userEmail,
  displayName = null,
  initialSettings,
  initialCategories = [],
  initialSummaries = null,
  initialDecisions,
  initialTodayDate,
}: DuesClientProps) {
  const { locale, t } = useI18n();
  const workspace = useWorkspaceData(
    userId,
    initialSettings,
    initialSummaries,
    initialDecisions
  );

  const effectiveSettings = workspace.settings ?? initialSettings;
  const timezone = effectiveSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  const currency = effectiveSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = effectiveSettings?.number_format ?? "auto";
  const todayDate = React.useMemo(
    () => initialTodayDate ?? getLocalDateKeyInTimezone(new Date(), timezone),
    [initialTodayDate, timezone]
  );

  const activeCategories =
    workspace.categories.length > 0 || !workspace.loading
      ? workspace.categories
      : initialCategories;
  const expenseCategories = activeCategories.filter(
    (c) => !c.is_hidden && c.type === "expense"
  );
  const activeLoans =
    workspace.loans.length > 0 || !workspace.loading
      ? workspace.loans
      : (initialDecisions?.loans ?? []);
  const activeBills =
    workspace.billsDues.length > 0 || !workspace.loading
      ? workspace.billsDues
      : (initialDecisions?.billsDues ?? []);

  // Loan creation state
  const [loanName, setLoanName] = React.useState("");
  const [loanType, setLoanType] = React.useState<LoanType>("personal");
  const [lender, setLender] = React.useState("");
  const [principal, setPrincipal] = React.useState("");
  const [interestRate, setInterestRate] = React.useState("0");
  const [emi, setEmi] = React.useState("");
  const [paidSoFar, setPaidSoFar] = React.useState("0");
  const [loanDueDate, setLoanDueDate] = React.useState("");
  const [loanRepeat, setLoanRepeat] = React.useState<DueRepeatRule>("monthly");
  const [savingLoan, setSavingLoan] = React.useState(false);
  const [loanError, setLoanError] = React.useState<string | null>(null);

  const [paymentInputs, setPaymentInputs] = React.useState<Record<string, string>>({});
  const [rateInputs, setRateInputs] = React.useState<Record<string, string>>({});
  const [loanCreateExpense, setLoanCreateExpense] = React.useState(true);

  // Bill / due creation state
  const [billName, setBillName] = React.useState("");
  const [billAmount, setBillAmount] = React.useState("");
  const [billDueDate, setBillDueDate] = React.useState(todayDate);
  const [billRepeat, setBillRepeat] = React.useState<DueRepeatRule>("monthly");
  const [billCatId, setBillCatId] = React.useState("");
  const [billCreateExpense, setBillCreateExpense] = React.useState(true);
  const [savingBill, setSavingBill] = React.useState(false);
  const [billError, setBillError] = React.useState<string | null>(null);

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoanError(null);
    if (!loanName.trim() || !lender.trim() || !principal.trim()) {
      setLoanError(t("validation.required"));
      return;
    }
    setSavingLoan(true);
    try {
      const res = await fetch("/api/loans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: loanName.trim(),
          loan_type: loanType,
          lender: lender.trim(),
          principal_amount: principal.trim(),
          annual_interest_rate: Number(interestRate) || 0,
          emi_amount: emi.trim() || null,
          paid_amount: paidSoFar.trim() || "0",
          due_date: loanDueDate || null,
          repeat_rule: loanRepeat,
        }),
      });
      const json = (await res.json()) as { loan?: LoanRecord; error?: string };
      if (!res.ok || !json.loan) {
        setLoanError(json.error ?? t("common.errorTitle"));
        return;
      }
      workspace.setLoans((prev) => [json.loan!, ...prev]);
      setLoanName("");
      setLender("");
      setPrincipal("");
      setInterestRate("0");
      setEmi("");
      setPaidSoFar("0");
      setLoanDueDate("");
    } catch {
      setLoanError(t("common.errorTitle"));
    } finally {
      setSavingLoan(false);
    }
  };

  const handleLoanPayment = async (loanId: string) => {
    const raw = (paymentInputs[loanId] ?? "").trim();
    if (!raw) return;
    const res = await fetch(`/api/loans/${loanId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        payment_amount: raw,
        create_expense: loanCreateExpense,
      }),
    });
    const json = (await res.json()) as {
      loan?: LoanRecord;
      transaction?: LocalTransaction | null;
    };
    if (res.ok && json.loan) {
      workspace.setLoans((prev) => prev.map((l) => (l.id === loanId ? json.loan! : l)));
      if (json.transaction) {
        workspace.setTransactions((prev) => [json.transaction!, ...prev]);
      }
      setPaymentInputs((prev) => ({ ...prev, [loanId]: "" }));
    }
  };

  const handleLoanRateChange = async (loanId: string) => {
    const raw = rateInputs[loanId];
    if (raw === undefined || raw === "") return;
    const res = await fetch(`/api/loans/${loanId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        annual_interest_rate: Number(raw),
        rate_change_date: todayDate,
      }),
    });
    const json = (await res.json()) as { loan?: LoanRecord };
    if (res.ok && json.loan) {
      workspace.setLoans((prev) => prev.map((l) => (l.id === loanId ? json.loan! : l)));
      setRateInputs((prev) => ({ ...prev, [loanId]: "" }));
    }
  };

  const handleDeleteLoan = async (loanId: string) => {
    const res = await fetch(`/api/loans/${loanId}`, { method: "DELETE" });
    if (res.ok) {
      workspace.setLoans((prev) => prev.filter((l) => l.id !== loanId));
    }
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setBillError(null);
    if (!billName.trim() || !billAmount.trim()) {
      setBillError(t("validation.required"));
      return;
    }
    setSavingBill(true);
    try {
      const res = await fetch("/api/dues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: billName.trim(),
          amount: billAmount.trim(),
          category_id: billCatId || null,
          due_date: billDueDate,
          repeat_rule: billRepeat,
        }),
      });
      const json = (await res.json()) as { billDue?: BillDueRecord; error?: string };
      if (!res.ok || !json.billDue) {
        setBillError(json.error ?? t("common.errorTitle"));
        return;
      }
      workspace.setBillsDues((prev) =>
        [...prev, json.billDue!].sort((a, b) => a.due_date.localeCompare(b.due_date))
      );
      setBillName("");
      setBillAmount("");
    } catch {
      setBillError(t("common.errorTitle"));
    } finally {
      setSavingBill(false);
    }
  };

  const handleMarkBillPaid = async (billId: string) => {
    const res = await fetch(`/api/dues/${billId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mark_paid: true,
        create_expense: billCreateExpense,
      }),
    });
    const json = (await res.json()) as {
      billDue?: BillDueRecord;
      transaction?: LocalTransaction | null;
    };
    if (res.ok && json.billDue) {
      workspace.setBillsDues((prev) =>
        prev.map((b) => (b.id === billId ? json.billDue! : b))
      );
      if (json.transaction) {
        workspace.setTransactions((prev) => [json.transaction!, ...prev]);
      }
    }
  };

  const handleDeleteBill = async (billId: string) => {
    const res = await fetch(`/api/dues/${billId}`, { method: "DELETE" });
    if (res.ok) {
      workspace.setBillsDues((prev) => prev.filter((b) => b.id !== billId));
    }
  };

  return (
    <AppShell
      userId={userId}
      userEmail={userEmail}
      displayName={displayName}
      timezone={timezone}
      serverPalette={effectiveSettings?.palette ?? null}
      wideLayout
    >
      <div className="w-full min-w-0 space-y-5">
        <div>
          <h1 className="break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {t("decisions.duesTitle")}
          </h1>
          <p className="mt-0.5 break-words text-sm text-muted-foreground">
            {t("decisions.duesSubtitle")}
          </p>
        </div>

        {/* Bills & Dues Section */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
          <div className="w-full min-w-0 md:col-span-1 lg:col-span-5">
            <WidgetCard title={t("decisions.addBillButton")}>
              <form onSubmit={handleSaveBill} className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="bill-name"
                    className="block text-xs font-semibold text-foreground"
                  >
                    {t("decisions.billNameLabel")}
                  </label>
                  <input
                    id="bill-name"
                    type="text"
                    value={billName}
                    onChange={(e) => setBillName(e.target.value)}
                    placeholder="Electricity / Internet"
                    className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="bill-amount"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("add.amountLabel")}
                    </label>
                    <input
                      id="bill-amount"
                      type="text"
                      inputMode="decimal"
                      value={billAmount}
                      onChange={(e) => setBillAmount(e.target.value)}
                      placeholder="1200"
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm text-foreground"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="bill-due"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.dueDateLabel")}
                    </label>
                    <input
                      id="bill-due"
                      type="date"
                      value={billDueDate}
                      onChange={(e) => setBillDueDate(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="bill-repeat"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.repeatRuleLabel")}
                    </label>
                    <select
                      id="bill-repeat"
                      value={billRepeat}
                      onChange={(e) => setBillRepeat(e.target.value as DueRepeatRule)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                    >
                      {REPEAT_RULES.map((r) => (
                        <option key={r} value={r}>
                          {t(`decisions.repeatRules.${r}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="bill-cat"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("add.categoryLabel")}
                    </label>
                    <select
                      id="bill-cat"
                      value={billCatId}
                      onChange={(e) => setBillCatId(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                    >
                      <option value="">{t("categories.others")}</option>
                      {expenseCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {resolveCategoryLabel(c, locale)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {billError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {billError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingBill}
                  className="btn-gold-gradient inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>{t("decisions.saveBillButton")}</span>
                </button>
              </form>
            </WidgetCard>
          </div>

          <div className="w-full min-w-0 md:col-span-1 lg:col-span-7">
            <WidgetCard
              title={t("decisions.billsSectionTitle")}
              headerRight={
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={billCreateExpense}
                    onChange={(e) => setBillCreateExpense(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  <span>{t("decisions.createExpenseCheckbox")}</span>
                </label>
              }
            >
              {activeBills.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center">
                  <Receipt className="size-6 text-primary" aria-hidden="true" />
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t("decisions.billsEmpty")}
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {activeBills.map((bill) => {
                    const days = computeDaysUntilDate(bill.due_date, todayDate);
                    const amt = minorToDecimalString(
                      parseDecimalMoneyToMinor(String(bill.amount), currency),
                      currency
                    );
                    const isPaid = bill.status === "paid";
                    return (
                      <li
                        key={bill.id}
                        className="flex flex-col gap-3 rounded-2xl border border-border bg-background/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-foreground">
                              {bill.name}
                            </span>
                            {isPaid ? (
                              <span className="rounded-full bg-income-muted px-2 py-0.5 text-[10px] font-semibold text-income">
                                {t("decisions.paidStatus")}
                              </span>
                            ) : (
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                  days < 0
                                    ? "bg-expense-muted text-expense"
                                    : days <= 3
                                      ? "bg-warning-muted text-warning"
                                      : "bg-accent text-accent-foreground"
                                )}
                              >
                                {days === 0
                                  ? t("decisions.dueTodayBadge")
                                  : days > 0
                                    ? t("decisions.dueInDaysBadge", { days })
                                    : t("decisions.overdueDaysBadge", {
                                        days: Math.abs(days),
                                      })}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {bill.due_date} ·{" "}
                            {t(`decisions.repeatRules.${bill.repeat_rule}`)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-foreground tabular-nums">
                            {formatCurrency(amt, { currency, numberFormat, locale })}
                          </span>
                          {!isPaid && (
                            <button
                              type="button"
                              onClick={() => void handleMarkBillPaid(bill.id)}
                              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-accent-foreground hover:opacity-90"
                            >
                              <CheckCircle2 className="size-3.5" aria-hidden="true" />
                              <span>{t("decisions.markPaidButton")}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteBill(bill.id)}
                            aria-label={`${t("common.delete")} ${bill.name}`}
                            className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border text-muted-foreground hover:bg-muted hover:text-destructive"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </WidgetCard>
          </div>
        </div>

        {/* Generic Loans & Rate History Section */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
          <div className="w-full min-w-0 md:col-span-1 lg:col-span-5">
            <WidgetCard title={t("decisions.addLoanButton")}>
              <form onSubmit={handleSaveLoan} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loan-name"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.loanNameLabel")}
                    </label>
                    <input
                      id="loan-name"
                      type="text"
                      value={loanName}
                      onChange={(e) => setLoanName(e.target.value)}
                      placeholder="Gold loan"
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loan-type"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.loanTypeLabel")}
                    </label>
                    <select
                      id="loan-type"
                      value={loanType}
                      onChange={(e) => setLoanType(e.target.value as LoanType)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                    >
                      {LOAN_TYPES.map((lt) => (
                        <option key={lt} value={lt}>
                          {t(`decisions.loanTypes.${lt}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loan-lender"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.lenderLabel")}
                    </label>
                    <input
                      id="loan-lender"
                      type="text"
                      value={lender}
                      onChange={(e) => setLender(e.target.value)}
                      placeholder="Bank"
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loan-principal"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.principalLabel")}
                    </label>
                    <input
                      id="loan-principal"
                      type="text"
                      inputMode="decimal"
                      value={principal}
                      onChange={(e) => setPrincipal(e.target.value)}
                      placeholder="100000"
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm text-foreground"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loan-rate"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.interestRateLabel")}
                    </label>
                    <input
                      id="loan-rate"
                      type="number"
                      min={0}
                      max={200}
                      step="0.05"
                      value={interestRate}
                      onChange={(e) => setInterestRate(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm text-foreground"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loan-emi"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.emiLabel")}
                    </label>
                    <input
                      id="loan-emi"
                      type="text"
                      inputMode="decimal"
                      value={emi}
                      onChange={(e) => setEmi(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm text-foreground"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loan-paid"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.paidAmountLabel")}
                    </label>
                    <input
                      id="loan-paid"
                      type="text"
                      inputMode="decimal"
                      value={paidSoFar}
                      onChange={(e) => setPaidSoFar(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm text-foreground"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loan-due"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.dueDateLabel")}
                    </label>
                    <input
                      id="loan-due"
                      type="date"
                      value={loanDueDate}
                      onChange={(e) => setLoanDueDate(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="loan-repeat"
                      className="block text-xs font-semibold text-foreground"
                    >
                      {t("decisions.repeatRuleLabel")}
                    </label>
                    <select
                      id="loan-repeat"
                      value={loanRepeat}
                      onChange={(e) => setLoanRepeat(e.target.value as DueRepeatRule)}
                      className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                    >
                      {REPEAT_RULES.map((r) => (
                        <option key={r} value={r}>
                          {t(`decisions.repeatRules.${r}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {loanError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {loanError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingLoan}
                  className="btn-brand-primary inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                >
                  <Landmark className="size-4" aria-hidden="true" />
                  <span>{t("decisions.saveLoanButton")}</span>
                </button>
              </form>
            </WidgetCard>
          </div>

          <div className="w-full min-w-0 md:col-span-1 lg:col-span-7">
            <WidgetCard
              title={t("decisions.loansSectionTitle")}
              headerRight={
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={loanCreateExpense}
                    onChange={(e) => setLoanCreateExpense(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  <span>{t("decisions.createExpenseCheckbox")}</span>
                </label>
              }
            >
              {activeLoans.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center">
                  <Landmark className="size-6 text-primary" aria-hidden="true" />
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t("decisions.loansEmpty")}
                  </p>
                </div>
              ) : (
                <ul className="space-y-4">
                  {activeLoans.map((loan) => {
                    const summary = computeLoanSummary(loan, todayDate, currency);
                    return (
                      <li
                        key={loan.id}
                        className="rounded-2xl border border-border bg-background/60 p-3.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-semibold text-foreground">
                                {loan.name}
                              </span>
                              <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                                {t(`decisions.loanTypes.${loan.loan_type}`)}
                              </span>
                              {loan.status === "closed" && (
                                <span className="rounded-full bg-income-muted px-2 py-0.5 text-[10px] font-semibold text-income">
                                  {t("decisions.statusClosed")}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {loan.lender} · {Number(loan.annual_interest_rate)}%
                              {loan.due_date ? ` · ${loan.due_date}` : ""}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => void handleDeleteLoan(loan.id)}
                            aria-label={`${t("common.delete")} ${loan.name}`}
                            className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border text-muted-foreground hover:bg-muted hover:text-destructive"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </button>
                        </div>

                        <div className="mt-2.5 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                          <p className="font-mono font-semibold text-foreground tabular-nums">
                            {t("decisions.outstandingLabel", {
                              amount: formatCurrency(summary.outstandingDecimal, {
                                currency,
                                numberFormat,
                                locale,
                              }),
                            })}
                          </p>
                          <p className="font-mono text-muted-foreground tabular-nums">
                            {t("decisions.monthlyInterestLabel", {
                              amount: formatCurrency(
                                summary.estimatedMonthlyInterestDecimal,
                                { currency, numberFormat, locale }
                              ),
                            })}
                          </p>
                          <p className="font-mono text-muted-foreground tabular-nums">
                            {t("decisions.annualInterestLabel", {
                              amount: formatCurrency(
                                summary.estimatedAnnualInterestDecimal,
                                { currency, numberFormat, locale }
                              ),
                            })}
                          </p>
                          {summary.estimatedTotalRemainingInterestDecimal &&
                            summary.estimatedPayoffMonths !== null && (
                              <p className="font-mono text-primary tabular-nums">
                                {t("decisions.totalEstInterestLabel", {
                                  amount: formatCurrency(
                                    summary.estimatedTotalRemainingInterestDecimal,
                                    { currency, numberFormat, locale }
                                  ),
                                })}{" "}
                                ·{" "}
                                {t("decisions.payoffMonthsLabel", {
                                  months: summary.estimatedPayoffMonths,
                                })}
                              </p>
                            )}
                        </div>

                        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${summary.progressPct}%` }}
                          />
                        </div>

                        {/* Payment & Rate change controls */}
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`${t("decisions.recordPaymentButton")} ${loan.name}`}
                            value={paymentInputs[loan.id] ?? ""}
                            onChange={(e) =>
                              setPaymentInputs((prev) => ({
                                ...prev,
                                [loan.id]: e.target.value,
                              }))
                            }
                            placeholder={loan.emi_amount ?? "5000"}
                            className="min-h-11 w-28 rounded-xl border border-input bg-background px-2.5 font-mono text-xs text-foreground"
                          />
                          <button
                            type="button"
                            onClick={() => void handleLoanPayment(loan.id)}
                            className="min-h-11 cursor-pointer rounded-xl bg-accent px-3 text-xs font-semibold text-accent-foreground hover:opacity-90"
                          >
                            {t("decisions.recordPaymentButton")}
                          </button>

                          <input
                            type="number"
                            min={0}
                            max={200}
                            step="0.05"
                            aria-label={`${t("decisions.updateRateButton")} ${loan.name}`}
                            value={rateInputs[loan.id] ?? ""}
                            onChange={(e) =>
                              setRateInputs((prev) => ({
                                ...prev,
                                [loan.id]: e.target.value,
                              }))
                            }
                            placeholder={String(loan.annual_interest_rate)}
                            className="min-h-11 w-24 rounded-xl border border-input bg-background px-2.5 font-mono text-xs text-foreground"
                          />
                          <button
                            type="button"
                            onClick={() => void handleLoanRateChange(loan.id)}
                            className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
                          >
                            <Percent className="size-3.5" aria-hidden="true" />
                            <span>{t("decisions.updateRateButton")}</span>
                          </button>
                        </div>

                        {loan.rate_changes && loan.rate_changes.length > 0 && (
                          <div className="mt-3 rounded-xl border border-border bg-muted/40 p-2.5">
                            <p className="text-[11px] font-semibold text-foreground">
                              {t("decisions.rateHistoryTitle")}
                            </p>
                            <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                              {loan.rate_changes.slice(0, 4).map((rc) => (
                                <li key={rc.id} className="font-mono">
                                  {t("decisions.rateChangedFromTo", {
                                    prev: Number(rc.previous_rate),
                                    next: Number(rc.new_rate),
                                    date: rc.effective_date,
                                  })}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </WidgetCard>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
