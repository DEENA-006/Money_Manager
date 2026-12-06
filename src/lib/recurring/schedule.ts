export type RecurringFrequency = "daily" | "weekly" | "monthly" | "yearly";

export interface RecurringScheduleRule {
  frequency: RecurringFrequency;
  day_of_month: number | null;
  start_date: string; // YYYY-MM-DD
  end_date: string | null; // YYYY-MM-DD
  last_generated_date: string | null; // YYYY-MM-DD
  is_paused: boolean;
}

export function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInMonth(year: number, month1To12: number): number {
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month1To12 - 1] ?? 30;
}

function parseIsoDateParts(dateStr: string): [number, number, number] {
  const [y, m, d] = dateStr.split("-").map(Number);
  return [y, m, d];
}

function formatIsoDateParts(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function addDaysIso(dateStr: string, days: number): string {
  const [y, m, d] = parseIsoDateParts(dateStr);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return formatIsoDateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Computes the next scheduled YYYY-MM-DD occurrence after `afterDate`
 * (or returns the first due date on/after `start_date` when `afterDate` is null).
 * Monthly rules with `day_of_month = 31` clamp cleanly to the last day of shorter months.
 */
export function getNextOccurrenceDate(
  rule: Pick<RecurringScheduleRule, "frequency" | "day_of_month" | "start_date">,
  afterDate: string | null
): string {
  const [startY, startM, startD] = parseIsoDateParts(rule.start_date);
  const anchorDay = rule.day_of_month ?? startD;

  if (!afterDate) {
    if (rule.frequency === "monthly") {
      const clampedStartDay = Math.min(anchorDay, daysInMonth(startY, startM));
      const candidate = formatIsoDateParts(startY, startM, clampedStartDay);
      if (candidate >= rule.start_date) {
        return candidate;
      }
      const nextMonth = startM === 12 ? 1 : startM + 1;
      const nextYear = startM === 12 ? startY + 1 : startY;
      return formatIsoDateParts(
        nextYear,
        nextMonth,
        Math.min(anchorDay, daysInMonth(nextYear, nextMonth))
      );
    }
    return rule.start_date;
  }

  switch (rule.frequency) {
    case "daily":
      return addDaysIso(afterDate, 1);
    case "weekly":
      return addDaysIso(afterDate, 7);
    case "monthly": {
      const [curY, curM] = parseIsoDateParts(afterDate);
      const nextMonth = curM === 12 ? 1 : curM + 1;
      const nextYear = curM === 12 ? curY + 1 : curY;
      const clampedDay = Math.min(anchorDay, daysInMonth(nextYear, nextMonth));
      return formatIsoDateParts(nextYear, nextMonth, clampedDay);
    }
    case "yearly": {
      const [curY] = parseIsoDateParts(afterDate);
      const nextYear = curY + 1;
      const clampedDay = Math.min(startD, daysInMonth(nextYear, startM));
      return formatIsoDateParts(nextYear, startM, clampedDay);
    }
  }
}

/**
 * Computes all due occurrence dates up to `upToDate` (in user's local timezone),
 * stopping at `end_date` if configured, and capping at `maxOccurrences` per run.
 */
export function computeDueOccurrences(
  rule: RecurringScheduleRule,
  upToDate: string,
  maxOccurrences = 366
): { dueDates: string[]; nextRunDate: string | null } {
  if (rule.is_paused) {
    return { dueDates: [], nextRunDate: null };
  }

  const ceiling = rule.end_date && rule.end_date < upToDate ? rule.end_date : upToDate;
  const dueDates: string[] = [];

  let cursor = rule.last_generated_date;
  let candidate = getNextOccurrenceDate(rule, cursor);

  while (candidate <= ceiling && dueDates.length < maxOccurrences) {
    if (candidate >= rule.start_date) {
      dueDates.push(candidate);
    }
    cursor = candidate;
    candidate = getNextOccurrenceDate(rule, cursor);
  }

  const nextCandidate = getNextOccurrenceDate(rule, cursor);
  const nextRunDate =
    rule.end_date && nextCandidate > rule.end_date ? null : nextCandidate;

  return { dueDates, nextRunDate };
}
