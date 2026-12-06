import { addDaysIso, daysInMonth } from "@/lib/recurring/schedule";

export type CalendarDayStatus =
  "logged" | "no_spending" | "missed" | "future" | "untracked";

export interface CalendarCell {
  date: string; // YYYY-MM-DD
  dayNumber: number;
  inCurrentMonth: boolean;
  status: CalendarDayStatus;
}

export interface StreakSummary {
  streakDays: number;
  firstLoggedDate: string | null;
  missedDates: string[];
  todayLogged: boolean;
  todayNoSpending: boolean;
}

export function computeStreakAndMissedDays(params: {
  transactionDates: string[];
  noSpendingDates: string[];
  todayDate: string;
}): StreakSummary {
  const txSet = new Set(params.transactionDates);
  const noSpendSet = new Set(params.noSpendingDates);
  const allLogged = new Set([...txSet, ...noSpendSet]);

  if (allLogged.size === 0) {
    return {
      streakDays: 0,
      firstLoggedDate: null,
      missedDates: [],
      todayLogged: false,
      todayNoSpending: false,
    };
  }

  const sortedDates = [...allLogged].sort();
  const firstLoggedDate = sortedDates[0];

  const todayLogged = allLogged.has(params.todayDate);
  const todayNoSpending = noSpendSet.has(params.todayDate);
  const yesterday = addDaysIso(params.todayDate, -1);

  // Streak counts backwards from today if logged today, else from yesterday if still active today.
  let streakDays = 0;
  let cursor = todayLogged
    ? params.todayDate
    : allLogged.has(yesterday)
      ? yesterday
      : null;

  while (cursor && allLogged.has(cursor)) {
    streakDays += 1;
    cursor = addDaysIso(cursor, -1);
  }

  // Missed days strictly from firstLoggedDate up to yesterday
  const missedDates: string[] = [];
  if (firstLoggedDate <= yesterday) {
    let dayCursor = firstLoggedDate;
    let guard = 0;
    while (dayCursor <= yesterday && guard < 1500) {
      if (!allLogged.has(dayCursor)) {
        missedDates.push(dayCursor);
      }
      dayCursor = addDaysIso(dayCursor, 1);
      guard += 1;
    }
  }

  return {
    streakDays,
    firstLoggedDate,
    missedDates,
    todayLogged,
    todayNoSpending,
  };
}

export function buildCatchUpMonthGrid(params: {
  year: number;
  month1To12: number;
  weekStartDay: "sunday" | "monday" | "saturday";
  todayDate: string;
  firstLoggedDate: string | null;
  transactionDates: Set<string>;
  noSpendingDates: Set<string>;
}): CalendarCell[] {
  const {
    year,
    month1To12,
    weekStartDay,
    todayDate,
    firstLoggedDate,
    transactionDates,
    noSpendingDates,
  } = params;

  const firstOfMonth = `${String(year).padStart(4, "0")}-${String(month1To12).padStart(2, "0")}-01`;
  const firstWeekday = new Date(Date.UTC(year, month1To12 - 1, 1)).getUTCDay(); // 0=Sun..6=Sat

  const startOffsetBase =
    weekStartDay === "monday" ? 1 : weekStartDay === "saturday" ? 6 : 0;
  const leadingBlankDays = (firstWeekday - startOffsetBase + 7) % 7;

  const totalMonthDays = daysInMonth(year, month1To12);
  const totalCells = Math.ceil((leadingBlankDays + totalMonthDays) / 7) * 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dayOffset = i - leadingBlankDays;
    const date = addDaysIso(firstOfMonth, dayOffset);
    const [cellY, cellM, cellD] = date.split("-").map(Number);
    const inCurrentMonth = cellY === year && cellM === month1To12;

    let status: CalendarDayStatus;
    if (date > todayDate) {
      status = "future";
    } else if (transactionDates.has(date)) {
      status = "logged";
    } else if (noSpendingDates.has(date)) {
      status = "no_spending";
    } else if (firstLoggedDate && date >= firstLoggedDate && date < todayDate) {
      status = "missed";
    } else {
      status = "untracked";
    }

    cells.push({
      date,
      dayNumber: cellD,
      inCurrentMonth,
      status,
    });
  }

  return cells;
}
