import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppLocale } from "@/config/app";
import { normalizeTimezone } from "@/lib/datetime/timezone";
import { normalizeLocale, translate } from "@/lib/i18n";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
} from "@/lib/money/amount";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import { addDaysIso } from "@/lib/recurring/schedule";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { dispatchWebPushForUser } from "@/lib/push/vapid";
import { sendTelegramMessage } from "@/lib/telegram/bot";

export type WeekdayKey =
  "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";

export type ReminderLogType = "reminder" | "nudge" | "weekly_summary";

export interface ReminderSettingsRow {
  user_id: string;
  language: string | null;
  currency: string | null;
  number_format: string | null;
  timezone: string | null;
  reminder_time: string | null;
  reminder_enabled: boolean | null;
  weekly_summary_enabled: boolean | null;
  weekly_summary_day: string | null;
  weekly_summary_time: string | null;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  telegram_enabled: boolean | null;
  telegram_chat_id: string | null;
}

export interface LocalClockSnapshot {
  localDate: string;
  weekday: WeekdayKey;
  hour: number;
  minute: number;
  minutesOfDay: number;
}

const WEEKDAY_MAP: Record<string, WeekdayKey> = {
  sun: "sunday",
  mon: "monday",
  tue: "tuesday",
  wed: "wednesday",
  thu: "thursday",
  fri: "friday",
  sat: "saturday",
};

const WEEKDAY_ORDER: readonly WeekdayKey[] = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

const DAILY_REMINDER_VARIANT_COUNT = 5;
const NUDGE_VARIANT_COUNT = 3;
const CRON_WINDOW_MINUTES = 15;
const NUDGE_DELAY_MINUTES = 120;
const USER_PAGE_SIZE = 100;
const USER_BATCH_CONCURRENCY = 10;

export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(timeStr.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function getLocalClockInTimezone(
  utcDate: Date,
  timezone?: string | null
): LocalClockSnapshot {
  const safeTz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(utcDate);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const rawHour = Number(map.hour ?? "0");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute ?? "0");
  const shortWeekday = (map.weekday ?? "sun").slice(0, 3).toLowerCase();
  const weekday = WEEKDAY_MAP[shortWeekday] ?? "sunday";

  return {
    localDate: `${map.year}-${map.month}-${map.day}`,
    weekday,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
  };
}

export function isInQuietHours(
  currentMinutes: number,
  quietStart: string | null | undefined,
  quietEnd: string | null | undefined
): boolean {
  const start = parseTimeToMinutes(quietStart);
  const end = parseTimeToMinutes(quietEnd);
  if (start === null || end === null || start === end) {
    return false;
  }
  if (start < end) {
    return currentMinutes >= start && currentMinutes < end;
  }
  return currentMinutes >= start || currentMinutes < end;
}

/**
 * Matches a current local clock snapshot against an anchor time + offsetMinutes
 * within a [0, windowMinutes) window, returning the exact anchor local_date (YYYY-MM-DD)
 * or null if outside the window. Handles midnight crossings cleanly.
 */
export function matchScheduledAnchorDate(
  clock: Pick<LocalClockSnapshot, "localDate" | "minutesOfDay">,
  anchorTimeStr: string | null | undefined,
  offsetMinutes = 0,
  windowMinutes = CRON_WINDOW_MINUTES
): string | null {
  const anchorMinutes = parseTimeToMinutes(anchorTimeStr);
  if (anchorMinutes === null) return null;

  const totalOffset = anchorMinutes + offsetMinutes;
  const dayShift = Math.floor(totalOffset / 1440);
  const targetMinutes = ((totalOffset % 1440) + 1440) % 1440;
  const delta = (clock.minutesOfDay - targetMinutes + 1440) % 1440;

  if (delta >= windowMinutes) {
    return null;
  }

  const wrappedMidnight = clock.minutesOfDay < targetMinutes ? 1 : 0;
  return addDaysIso(clock.localDate, -(dayShift + wrappedMidnight));
}

export function matchWeeklySummaryLocalDate(
  clock: LocalClockSnapshot,
  scheduledDay: string | null | undefined,
  scheduledTime: string | null | undefined,
  windowMinutes = CRON_WINDOW_MINUTES
): string | null {
  const targetDay = (scheduledDay ?? "sunday").toLowerCase() as WeekdayKey;
  if (!WEEKDAY_ORDER.includes(targetDay)) return null;

  const targetMinutes = parseTimeToMinutes(scheduledTime);
  if (targetMinutes === null) return null;

  const delta = (clock.minutesOfDay - targetMinutes + 1440) % 1440;
  if (delta >= windowMinutes) return null;

  const currentIdx = WEEKDAY_ORDER.indexOf(clock.weekday);
  const targetIdx = WEEKDAY_ORDER.indexOf(targetDay);
  const wrappedMidnight = clock.minutesOfDay < targetMinutes;
  const expectedIdx = wrappedMidnight ? (currentIdx + 6) % 7 : currentIdx;

  if (expectedIdx !== targetIdx) {
    return null;
  }

  return wrappedMidnight ? addDaysIso(clock.localDate, -1) : clock.localDate;
}

export function pickRotatingVariantIndex(localDate: string, count: number): number {
  let hash = 0;
  for (let i = 0; i < localDate.length; i += 1) {
    hash = (hash * 31 + localDate.charCodeAt(i)) >>> 0;
  }
  return hash % count;
}

export function buildDailyReminderCopy(
  locale: AppLocale,
  localDate: string,
  type: "reminder" | "nudge"
): { title: string; body: string } {
  if (type === "nudge") {
    const idx = pickRotatingVariantIndex(localDate, NUDGE_VARIANT_COUNT);
    return {
      title: translate(locale, "reminders.nudgeTitle"),
      body: translate(locale, `reminders.nudgeVariants.${idx}`),
    };
  }
  const idx = pickRotatingVariantIndex(localDate, DAILY_REMINDER_VARIANT_COUNT);
  return {
    title: translate(locale, "reminders.dailyTitle"),
    body: translate(locale, `reminders.dailyVariants.${idx}`),
  };
}

interface TransactionSummaryRow {
  amount: string;
  category_id: string | null;
}

interface CategoryLookupRow {
  id: string;
  name: string;
  system_key: string | null;
  is_custom_name: boolean;
}

export function computeWeeklySummaryStats(
  expenses: TransactionSummaryRow[],
  categories: CategoryLookupRow[],
  options: {
    currency: string;
    numberFormat: NumberFormatMode;
    locale: AppLocale;
  }
): {
  totalMinor: bigint;
  formattedTotal: string;
  topCategoryLabel: string | null;
} {
  let totalMinor = BigInt(0);
  const perCategory = new Map<string, bigint>();
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  for (const tx of expenses) {
    try {
      const minor = parseDecimalMoneyToMinor(String(tx.amount), options.currency);
      totalMinor = addMinor(totalMinor, minor);
      const catKey = tx.category_id ?? "__uncategorized__";
      perCategory.set(catKey, addMinor(perCategory.get(catKey) ?? BigInt(0), minor));
    } catch {
      // Skip malformed row safely
    }
  }

  let topKey: string | null = null;
  let topAmount = BigInt(-1);
  for (const [catKey, catAmount] of perCategory.entries()) {
    if (catAmount > topAmount) {
      topAmount = catAmount;
      topKey = catKey;
    }
  }

  let topCategoryLabel: string | null = null;
  if (topKey) {
    const cat = categoryMap.get(topKey);
    if (cat) {
      topCategoryLabel = resolveCategoryLabel(cat, options.locale);
    } else {
      topCategoryLabel = translate(options.locale, "categories.others");
    }
  }

  const formattedTotal = formatCurrency(
    minorToDecimalString(totalMinor, options.currency),
    {
      currency: options.currency,
      numberFormat: options.numberFormat,
      locale: options.locale,
    }
  );

  return {
    totalMinor,
    formattedTotal,
    topCategoryLabel,
  };
}

async function hasActivityOnLocalDate(
  adminSupabase: SupabaseClient,
  userId: string,
  localDate: string
): Promise<boolean> {
  const [txRes, dailyRes] = await Promise.all([
    adminSupabase
      .from("transactions")
      .select("id")
      .eq("user_id", userId)
      .eq("tx_date", localDate)
      .is("deleted_at", null)
      .limit(1),
    adminSupabase
      .from("daily_logs")
      .select("id")
      .eq("user_id", userId)
      .eq("log_date", localDate)
      .limit(1),
  ]);

  return Boolean(
    (txRes.data && txRes.data.length > 0) || (dailyRes.data && dailyRes.data.length > 0)
  );
}

async function claimReminderSlot(
  adminSupabase: SupabaseClient,
  userId: string,
  localDate: string,
  type: ReminderLogType
): Promise<boolean> {
  const { error } = await adminSupabase.from("reminder_log").insert({
    user_id: userId,
    local_date: localDate,
    type,
    sent_at: new Date().toISOString(),
  });

  if (!error) return true;
  // Duplicate unique constraint (23505) means already sent for this user/local_date/type
  return false;
}

async function deliverReminderToUser(
  adminSupabase: SupabaseClient,
  user: ReminderSettingsRow,
  type: ReminderLogType,
  localDate: string,
  title: string,
  body: string,
  link: string
): Promise<{
  delivered: boolean;
  pushSent: number;
  pushRemoved: number;
  telegramSent: number;
}> {
  const claimed = await claimReminderSlot(adminSupabase, user.user_id, localDate, type);
  if (!claimed) {
    return { delivered: false, pushSent: 0, pushRemoved: 0, telegramSent: 0 };
  }

  await adminSupabase.from("notifications").insert({
    user_id: user.user_id,
    type,
    title,
    body,
    link,
  });

  const pushResult = await dispatchWebPushForUser(adminSupabase, user.user_id, {
    title,
    body,
    url: link,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: `mm-${type}-${localDate}`,
  });

  let telegramSent = 0;
  if (user.telegram_enabled && user.telegram_chat_id) {
    const ok = await sendTelegramMessage(user.telegram_chat_id, `${title}\n${body}`);
    if (ok) telegramSent = 1;
  }

  return {
    delivered: true,
    pushSent: pushResult.sent,
    pushRemoved: pushResult.removed,
    telegramSent,
  };
}

export interface CronRemindersSummary {
  processedUsers: number;
  remindersSent: number;
  nudgesSent: number;
  weeklySummariesSent: number;
  pushSent: number;
  pushRemoved: number;
  telegramSent: number;
}

async function processUserReminders(
  adminSupabase: SupabaseClient,
  user: ReminderSettingsRow,
  nowUtc: Date,
  summary: CronRemindersSummary
): Promise<void> {
  const locale = normalizeLocale(user.language);
  const clock = getLocalClockInTimezone(nowUtc, user.timezone);

  if (
    isInQuietHours(clock.minutesOfDay, user.quiet_hours_start, user.quiet_hours_end)
  ) {
    return;
  }

  if (user.reminder_enabled) {
    const reminderDate = matchScheduledAnchorDate(clock, user.reminder_time, 0);
    if (reminderDate) {
      const copy = buildDailyReminderCopy(locale, reminderDate, "reminder");
      const res = await deliverReminderToUser(
        adminSupabase,
        user,
        "reminder",
        reminderDate,
        copy.title,
        copy.body,
        "/add"
      );
      if (res.delivered) {
        summary.remindersSent += 1;
        summary.pushSent += res.pushSent;
        summary.pushRemoved += res.pushRemoved;
        summary.telegramSent += res.telegramSent;
      }
    }

    const nudgeDate = matchScheduledAnchorDate(
      clock,
      user.reminder_time,
      NUDGE_DELAY_MINUTES
    );
    if (nudgeDate) {
      const loggedToday = await hasActivityOnLocalDate(
        adminSupabase,
        user.user_id,
        nudgeDate
      );
      if (!loggedToday) {
        const copy = buildDailyReminderCopy(locale, nudgeDate, "nudge");
        const res = await deliverReminderToUser(
          adminSupabase,
          user,
          "nudge",
          nudgeDate,
          copy.title,
          copy.body,
          "/add"
        );
        if (res.delivered) {
          summary.nudgesSent += 1;
          summary.pushSent += res.pushSent;
          summary.pushRemoved += res.pushRemoved;
          summary.telegramSent += res.telegramSent;
        }
      }
    }
  }

  if (user.weekly_summary_enabled) {
    const summaryDate = matchWeeklySummaryLocalDate(
      clock,
      user.weekly_summary_day ?? "sunday",
      user.weekly_summary_time ?? "19:00:00"
    );

    if (summaryDate) {
      const startDate = addDaysIso(summaryDate, -6);
      const currency = (user.currency ?? "INR").toUpperCase();
      const numberFormat = (user.number_format ?? "auto") as NumberFormatMode;

      const [txRes, catRes] = await Promise.all([
        adminSupabase
          .from("transactions")
          .select("amount, category_id")
          .eq("user_id", user.user_id)
          .eq("type", "expense")
          .is("deleted_at", null)
          .gte("tx_date", startDate)
          .lte("tx_date", summaryDate),
        adminSupabase
          .from("categories")
          .select("id, name, system_key, is_custom_name")
          .eq("user_id", user.user_id),
      ]);

      const stats = computeWeeklySummaryStats(
        (txRes.data ?? []) as TransactionSummaryRow[],
        (catRes.data ?? []) as CategoryLookupRow[],
        { currency, numberFormat, locale }
      );

      const title = translate(locale, "reminders.weeklyTitle");
      const body =
        stats.totalMinor === BigInt(0)
          ? translate(locale, "reminders.weeklyZeroBody")
          : translate(locale, "reminders.weeklyBody", {
              amount: stats.formattedTotal,
              category:
                stats.topCategoryLabel ?? translate(locale, "categories.others"),
            });

      const res = await deliverReminderToUser(
        adminSupabase,
        user,
        "weekly_summary",
        summaryDate,
        title,
        body,
        "/history"
      );
      if (res.delivered) {
        summary.weeklySummariesSent += 1;
        summary.pushSent += res.pushSent;
        summary.pushRemoved += res.pushRemoved;
        summary.telegramSent += res.telegramSent;
      }
    }
  }
}

export async function runScheduledReminders(
  adminSupabase: SupabaseClient,
  nowUtc: Date = new Date()
): Promise<CronRemindersSummary> {
  const summary: CronRemindersSummary = {
    processedUsers: 0,
    remindersSent: 0,
    nudgesSent: 0,
    weeklySummariesSent: 0,
    pushSent: 0,
    pushRemoved: 0,
    telegramSent: 0,
  };

  let offset = 0;

  while (true) {
    const { data: users, error } = await adminSupabase
      .from("settings")
      .select(
        "user_id, language, currency, number_format, timezone, reminder_time, reminder_enabled, weekly_summary_enabled, weekly_summary_day, weekly_summary_time, quiet_hours_start, quiet_hours_end, telegram_enabled, telegram_chat_id"
      )
      .or("reminder_enabled.eq.true,weekly_summary_enabled.eq.true")
      .order("user_id", { ascending: true })
      .range(offset, offset + USER_PAGE_SIZE - 1);

    if (error || !users || users.length === 0) {
      break;
    }

    const typedUsers = users as ReminderSettingsRow[];
    for (let i = 0; i < typedUsers.length; i += USER_BATCH_CONCURRENCY) {
      const batch = typedUsers.slice(i, i + USER_BATCH_CONCURRENCY);
      await Promise.all(
        batch.map((user) => processUserReminders(adminSupabase, user, nowUtc, summary))
      );
    }

    summary.processedUsers += typedUsers.length;

    if (typedUsers.length < USER_PAGE_SIZE) {
      break;
    }
    offset += USER_PAGE_SIZE;
  }

  return summary;
}
