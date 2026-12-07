import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
  subtractMinor,
} from "@/lib/money/amount";
import { addDaysIso, daysInMonth } from "@/lib/recurring/schedule";
import type { DueRepeatRule, LoanRecord } from "@/lib/decisions/types";

export interface LoanSummary {
  loan: LoanRecord;
  principalMinor: bigint;
  principalDecimal: string;
  paidMinor: bigint;
  paidDecimal: string;
  outstandingMinor: bigint;
  outstandingDecimal: string;
  progressPct: number;
  estimatedMonthlyInterestMinor: bigint;
  estimatedMonthlyInterestDecimal: string;
  estimatedAnnualInterestMinor: bigint;
  estimatedAnnualInterestDecimal: string;
  estimatedTotalRemainingInterestMinor: bigint | null;
  estimatedTotalRemainingInterestDecimal: string | null;
  estimatedPayoffMonths: number | null;
  daysUntilDue: number | null;
}

function toUtcDayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/**
 * Signed integer day offset (`targetDate - fromDate`).
 * 0 = due today, 3 = due in 3 days, -2 = 2 days overdue.
 */
export function computeDaysUntilDate(targetDate: string, fromDate: string): number {
  return toUtcDayNumber(targetDate) - toUtcDayNumber(fromDate);
}

/**
 * Advances a bill or loan due date by its repeat rule while clamping month ends
 * cleanly (e.g. Jan 31 + monthly -> Feb 28 / Feb 29). Returns null for 'none'.
 */
export function advanceDateByRepeatRule(
  dateIso: string,
  repeatRule: DueRepeatRule
): string | null {
  if (repeatRule === "none") return null;
  if (repeatRule === "weekly") return addDaysIso(dateIso, 7);

  const [y, m, d] = dateIso.slice(0, 10).split("-").map(Number);
  const deltaMonths =
    repeatRule === "monthly" ? 1 : repeatRule === "quarterly" ? 3 : 12;

  const totalMonths = y * 12 + (m - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (totalMonths % 12) + 1;
  const clampedDay = Math.min(d, daysInMonth(nextYear, nextMonth));

  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

export function computeLoanSummary(
  loan: LoanRecord,
  todayDate: string,
  currency = "INR"
): LoanSummary {
  const principalMinor = parseDecimalMoneyToMinor(
    String(loan.principal_amount),
    currency
  );
  const paidMinor = parseDecimalMoneyToMinor(String(loan.paid_amount), currency);
  const outstandingMinor =
    principalMinor > paidMinor ? subtractMinor(principalMinor, paidMinor) : BigInt(0);

  const rawTenths =
    principalMinor > BigInt(0)
      ? Number((paidMinor * BigInt(1000)) / principalMinor)
      : 0;
  const progressPct = Math.min(100, Math.max(0, Math.round(rawTenths) / 10));

  const annualRateBps = BigInt(
    Math.max(0, Math.round(Number(loan.annual_interest_rate ?? 0) * 100))
  );
  // annualInterest = outstanding * (annualRateBps / 10000)
  const estimatedAnnualInterestMinor =
    (outstandingMinor * annualRateBps + BigInt(5000)) / BigInt(10000);
  // monthlyInterest = annualInterest / 12
  const estimatedMonthlyInterestMinor =
    (outstandingMinor * annualRateBps + BigInt(60000)) / BigInt(120000);

  let estimatedPayoffMonths: number | null = null;
  let estimatedTotalRemainingInterestMinor: bigint | null = null;

  if (outstandingMinor === BigInt(0)) {
    estimatedPayoffMonths = 0;
    estimatedTotalRemainingInterestMinor = BigInt(0);
  } else if (loan.emi_amount) {
    const emiMinor = parseDecimalMoneyToMinor(String(loan.emi_amount), currency);
    if (emiMinor > estimatedMonthlyInterestMinor) {
      let balance = outstandingMinor;
      let totalInterest = BigInt(0);
      let months = 0;
      while (balance > BigInt(0) && months < 360) {
        const monthInterest =
          (balance * annualRateBps + BigInt(60000)) / BigInt(120000);
        if (emiMinor <= monthInterest) {
          break;
        }
        totalInterest = addMinor(totalInterest, monthInterest);
        const totalDue = addMinor(balance, monthInterest);
        if (emiMinor >= totalDue) {
          balance = BigInt(0);
        } else {
          balance = subtractMinor(totalDue, emiMinor);
        }
        months += 1;
      }
      if (balance === BigInt(0)) {
        estimatedPayoffMonths = months;
        estimatedTotalRemainingInterestMinor = totalInterest;
      }
    }
  }

  const daysUntilDue =
    loan.status === "active" && loan.due_date
      ? computeDaysUntilDate(loan.due_date, todayDate)
      : null;

  return {
    loan,
    principalMinor,
    principalDecimal: minorToDecimalString(principalMinor, currency),
    paidMinor,
    paidDecimal: minorToDecimalString(paidMinor, currency),
    outstandingMinor,
    outstandingDecimal: minorToDecimalString(outstandingMinor, currency),
    progressPct,
    estimatedMonthlyInterestMinor,
    estimatedMonthlyInterestDecimal: minorToDecimalString(
      estimatedMonthlyInterestMinor,
      currency
    ),
    estimatedAnnualInterestMinor,
    estimatedAnnualInterestDecimal: minorToDecimalString(
      estimatedAnnualInterestMinor,
      currency
    ),
    estimatedTotalRemainingInterestMinor,
    estimatedTotalRemainingInterestDecimal:
      estimatedTotalRemainingInterestMinor !== null
        ? minorToDecimalString(estimatedTotalRemainingInterestMinor, currency)
        : null,
    estimatedPayoffMonths,
    daysUntilDue,
  };
}

export function matchDueReminderOffset({
  dueDate,
  localDate,
  reminderDaysBefore,
}: {
  dueDate: string | null | undefined;
  localDate: string;
  reminderDaysBefore: readonly number[];
}): number | null {
  if (!dueDate) return null;
  const daysUntil = computeDaysUntilDate(dueDate, localDate);
  for (const offset of reminderDaysBefore) {
    if (daysUntil === offset) return offset;
  }
  return null;
}
