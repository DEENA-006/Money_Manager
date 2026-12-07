import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppLocale } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { normalizeLocale, translate } from "@/lib/i18n";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import {
  addMinor,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
} from "@/lib/money/amount";
import { dispatchWebPushForUser } from "@/lib/push/vapid";
import { sendTelegramMessage } from "@/lib/telegram/bot";
import { getLocalClockInTimezone, isInQuietHours } from "@/lib/reminders/scheduler";
import { matchDueReminderOffset } from "@/lib/decisions/loans";
import type { BillDueRecord, BudgetRecord, LoanRecord } from "@/lib/decisions/types";

export interface DueReminderMatch {
  entity: "bill" | "loan";
  recordId: string;
  name: string;
  dueDate: string;
  daysBefore: number;
  amount: string;
  alertKey: string;
}

interface AlertSettingsRow {
  user_id: string;
  language: string | null;
  currency: string | null;
  number_format: string | null;
  timezone: string | null;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  telegram_enabled: boolean | null;
  telegram_chat_id: string | null;
  budget_alerts_enabled: boolean | null;
  due_reminders_enabled: boolean | null;
  due_reminder_days_before: number[] | null;
}

const USER_PAGE_SIZE = 100;
const USER_BATCH_CONCURRENCY = 10;

export function collectDueReminderMatches({
  bills,
  loans,
  localDate,
  reminderDaysBefore,
}: {
  bills: BillDueRecord[];
  loans: LoanRecord[];
  localDate: string;
  reminderDaysBefore: readonly number[];
}): DueReminderMatch[] {
  const daysSet =
    reminderDaysBefore.length > 0 ? reminderDaysBefore : ([3, 1] as const);
  const matches: DueReminderMatch[] = [];

  for (const bill of bills) {
    if (bill.status !== "upcoming") continue;
    const offset = matchDueReminderOffset({
      dueDate: bill.due_date,
      localDate,
      reminderDaysBefore: daysSet,
    });
    if (offset !== null) {
      matches.push({
        entity: "bill",
        recordId: bill.id,
        name: bill.name,
        dueDate: bill.due_date,
        daysBefore: offset,
        amount: String(bill.amount),
        alertKey: `due:bill:${bill.id}:${bill.due_date}:d${offset}`,
      });
    }
  }

  for (const loan of loans) {
    if (loan.status !== "active" || !loan.due_date) continue;
    const offset = matchDueReminderOffset({
      dueDate: loan.due_date,
      localDate,
      reminderDaysBefore: daysSet,
    });
    if (offset !== null) {
      const dueAmt = loan.emi_amount ?? loan.principal_amount;
      matches.push({
        entity: "loan",
        recordId: loan.id,
        name: loan.name,
        dueDate: loan.due_date,
        daysBefore: offset,
        amount: String(dueAmt),
        alertKey: `due:loan:${loan.id}:${loan.due_date}:d${offset}`,
      });
    }
  }

  return matches;
}

async function claimAlertSlot(
  supabase: SupabaseClient,
  userId: string,
  alertKey: string,
  localDate: string
): Promise<boolean> {
  const { error } = await supabase.from("alert_dispatch_log").insert({
    user_id: userId,
    alert_key: alertKey,
    local_date: localDate,
  });
  return !error;
}

async function deliverPhase4Alert(
  supabase: SupabaseClient,
  user: AlertSettingsRow,
  type: "budget_alert" | "due_reminder",
  title: string,
  body: string,
  link: string,
  tag: string,
  quietNow: boolean
): Promise<{ pushed: boolean; bellSaved: boolean }> {
  const { error: notifErr } = await supabase.from("notifications").insert({
    user_id: user.user_id,
    type,
    title,
    body,
    link,
  });
  const bellSaved = !notifErr;

  let pushed = false;
  if (!quietNow) {
    const pushRes = await dispatchWebPushForUser(supabase, user.user_id, {
      title,
      body,
      url: link,
      tag,
    });
    pushed = pushRes.sent > 0;
    if (!pushed && user.telegram_enabled && user.telegram_chat_id) {
      await sendTelegramMessage(user.telegram_chat_id, `${title}\n${body}`);
    }
  }

  return { pushed, bellSaved };
}

export async function evaluateUserBudgetAlerts(
  supabase: SupabaseClient,
  userId: string,
  nowUtc = new Date(),
  preloadedSettings?: AlertSettingsRow | null
): Promise<{ alertsSent: number }> {
  let settingsRow = preloadedSettings ?? null;
  if (!settingsRow) {
    const { data } = await supabase
      .from("settings")
      .select(
        "user_id, language, currency, number_format, timezone, quiet_hours_start, quiet_hours_end, telegram_enabled, telegram_chat_id, budget_alerts_enabled, due_reminders_enabled, due_reminder_days_before"
      )
      .eq("user_id", userId)
      .maybeSingle();
    settingsRow = (data as AlertSettingsRow | null) ?? null;
  }

  if (!settingsRow || settingsRow.budget_alerts_enabled === false) {
    return { alertsSent: 0 };
  }

  const locale: AppLocale = normalizeLocale(settingsRow.language);
  const currency = settingsRow.currency ?? "INR";
  const numberFormat = (settingsRow.number_format ?? "auto") as NumberFormatMode;
  const clock = getLocalClockInTimezone(nowUtc, settingsRow.timezone);
  const quietNow = isInQuietHours(
    clock.minutesOfDay,
    settingsRow.quiet_hours_start,
    settingsRow.quiet_hours_end
  );
  const monthKey = clock.localDate.slice(0, 7);
  const monthStart = `${monthKey}-01`;
  const monthEnd = `${monthKey}-31`;

  const { data: budgets } = await supabase
    .from("budgets")
    .select("*")
    .eq("user_id", userId)
    .eq("period", "monthly");

  const activeBudgets = (budgets ?? []) as BudgetRecord[];
  if (activeBudgets.length === 0) return { alertsSent: 0 };

  const [txRes, catsRes] = await Promise.all([
    supabase
      .from("transactions")
      .select("category_id, amount, currency")
      .eq("user_id", userId)
      .eq("type", "expense")
      .is("deleted_at", null)
      .gte("tx_date", monthStart)
      .lte("tx_date", monthEnd),
    supabase
      .from("categories")
      .select("id, system_key, name, is_custom_name")
      .eq("user_id", userId),
  ]);

  let totalSpend = BigInt(0);
  const byCategory = new Map<string, bigint>();
  for (const tx of txRes.data ?? []) {
    const minor = parseDecimalMoneyToMinor(
      String(tx.amount),
      (tx.currency as string) || currency
    );
    totalSpend = addMinor(totalSpend, minor);
    if (tx.category_id) {
      byCategory.set(
        tx.category_id as string,
        addMinor(byCategory.get(tx.category_id as string) ?? BigInt(0), minor)
      );
    }
  }

  const catMap = new Map(
    (catsRes.data ?? []).map((c) => [
      c.id as string,
      resolveCategoryLabel(
        {
          name: c.name as string,
          system_key: (c.system_key as string | null) ?? null,
          is_custom_name: Boolean(c.is_custom_name),
        },
        locale
      ),
    ])
  );

  let alertsSent = 0;

  for (const budget of activeBudgets) {
    const limitMinor = parseDecimalMoneyToMinor(String(budget.amount), currency);
    if (limitMinor <= BigInt(0)) continue;

    const spentMinor =
      budget.category_id === null
        ? totalSpend
        : (byCategory.get(budget.category_id) ?? BigInt(0));
    const pct = Math.round(Number((spentMinor * BigInt(1000)) / limitMinor) / 10);

    const threshold: 100 | 80 | null =
      pct >= 100 && budget.alert_100_enabled
        ? 100
        : pct >= 80 && budget.alert_80_enabled
          ? 80
          : null;

    if (!threshold) continue;

    const alertKey = `budget:${budget.id}:${monthKey}:${threshold}`;
    const claimed = await claimAlertSlot(supabase, userId, alertKey, clock.localDate);
    if (!claimed) continue;

    const label =
      budget.category_id === null
        ? translate(locale, "decisions.overallBudgetLabel")
        : (catMap.get(budget.category_id) ?? translate(locale, "categories.others"));

    const title = translate(
      locale,
      threshold === 100
        ? "decisions.budgetAlert100Title"
        : "decisions.budgetAlert80Title",
      { category: label, pct }
    );
    const body = translate(locale, "decisions.budgetAlertBody", {
      category: label,
      spent: formatCurrency(minorToDecimalString(spentMinor, currency), {
        currency,
        numberFormat,
        locale,
      }),
      limit: formatCurrency(String(budget.amount), {
        currency,
        numberFormat,
        locale,
      }),
    });

    await deliverPhase4Alert(
      supabase,
      settingsRow,
      "budget_alert",
      title,
      body,
      "/budget",
      `budget-${threshold}-${budget.id}`,
      quietNow
    );
    alertsSent += 1;
  }

  return { alertsSent };
}

async function processUserDueAndBudgetAlerts(
  adminSupabase: SupabaseClient,
  user: AlertSettingsRow,
  nowUtc: Date
): Promise<{ dueAlertsSent: number; budgetAlertsSent: number; pushSent: number }> {
  let dueAlertsSent = 0;
  let pushSent = 0;

  const locale: AppLocale = normalizeLocale(user.language);
  const currency = user.currency ?? "INR";
  const numberFormat = (user.number_format ?? "auto") as NumberFormatMode;
  const clock = getLocalClockInTimezone(nowUtc, user.timezone);
  const quietNow = isInQuietHours(
    clock.minutesOfDay,
    user.quiet_hours_start,
    user.quiet_hours_end
  );

  if (user.due_reminders_enabled !== false) {
    const [billsRes, loansRes] = await Promise.all([
      adminSupabase
        .from("bills_dues")
        .select("*")
        .eq("user_id", user.user_id)
        .eq("status", "upcoming"),
      adminSupabase
        .from("loans")
        .select("*")
        .eq("user_id", user.user_id)
        .eq("status", "active")
        .not("due_date", "is", null),
    ]);

    const daysBefore =
      Array.isArray(user.due_reminder_days_before) &&
      user.due_reminder_days_before.length > 0
        ? user.due_reminder_days_before
        : [3, 1];

    const matches = collectDueReminderMatches({
      bills: (billsRes.data ?? []) as BillDueRecord[],
      loans: (loansRes.data ?? []) as LoanRecord[],
      localDate: clock.localDate,
      reminderDaysBefore: daysBefore,
    });

    for (const match of matches) {
      const claimed = await claimAlertSlot(
        adminSupabase,
        user.user_id,
        match.alertKey,
        clock.localDate
      );
      if (!claimed) continue;

      const amountLabel = formatCurrency(match.amount, {
        currency,
        numberFormat,
        locale,
      });

      const title =
        match.daysBefore === 0
          ? translate(locale, "decisions.dueAlertTodayTitle", { name: match.name })
          : match.daysBefore === 1
            ? translate(locale, "decisions.dueAlertTomorrowTitle", { name: match.name })
            : translate(locale, "decisions.dueAlertDaysTitle", {
                name: match.name,
                days: match.daysBefore,
              });

      const body = translate(locale, "decisions.dueAlertBody", {
        name: match.name,
        amount: amountLabel,
        date: match.dueDate,
      });

      const delivery = await deliverPhase4Alert(
        adminSupabase,
        user,
        "due_reminder",
        title,
        body,
        "/dues",
        match.alertKey,
        quietNow
      );
      dueAlertsSent += 1;
      if (delivery.pushed) pushSent += 1;
    }
  }

  const budgetRes = await evaluateUserBudgetAlerts(
    adminSupabase,
    user.user_id,
    nowUtc,
    user
  );

  return {
    dueAlertsSent,
    budgetAlertsSent: budgetRes.alertsSent,
    pushSent,
  };
}

export async function runDueAndBudgetNotifications(
  adminSupabase: SupabaseClient,
  nowUtc = new Date()
): Promise<{
  scannedUsers: number;
  dueAlertsSent: number;
  budgetAlertsSent: number;
  pushSent: number;
}> {
  let offset = 0;
  let scannedUsers = 0;
  let dueAlertsSent = 0;
  let budgetAlertsSent = 0;
  let pushSent = 0;

  while (true) {
    const { data: users, error } = await adminSupabase
      .from("settings")
      .select(
        "user_id, language, currency, number_format, timezone, quiet_hours_start, quiet_hours_end, telegram_enabled, telegram_chat_id, budget_alerts_enabled, due_reminders_enabled, due_reminder_days_before"
      )
      .order("user_id", { ascending: true })
      .range(offset, offset + USER_PAGE_SIZE - 1);

    if (error || !users || users.length === 0) break;

    const batchRows = users as AlertSettingsRow[];
    scannedUsers += batchRows.length;

    for (let i = 0; i < batchRows.length; i += USER_BATCH_CONCURRENCY) {
      const slice = batchRows.slice(i, i + USER_BATCH_CONCURRENCY);
      const results = await Promise.all(
        slice.map((u) => processUserDueAndBudgetAlerts(adminSupabase, u, nowUtc))
      );
      for (const r of results) {
        dueAlertsSent += r.dueAlertsSent;
        budgetAlertsSent += r.budgetAlertsSent;
        pushSent += r.pushSent;
      }
    }

    if (batchRows.length < USER_PAGE_SIZE) break;
    offset += USER_PAGE_SIZE;
  }

  return { scannedUsers, dueAlertsSent, budgetAlertsSent, pushSent };
}
