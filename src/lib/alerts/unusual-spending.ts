import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppLocale } from "@/config/app";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { shiftMonthKey } from "@/lib/dashboard/aggregations";
import type {
  UnusualAlertRuleType,
  UnusualAlertSensitivity,
} from "@/lib/decisions/types";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import { normalizeLocale, translate } from "@/lib/i18n";
import { minorToDecimalString, parseDecimalMoneyToMinor } from "@/lib/money/amount";
import { dispatchWebPushForUser } from "@/lib/push/vapid";
import { getLocalClockInTimezone, isInQuietHours } from "@/lib/reminders/scheduler";
import { daysInMonth } from "@/lib/recurring/schedule";
import { sendTelegramMessage } from "@/lib/telegram/bot";

export interface AlertTxInput {
  id: string;
  user_id?: string;
  category_id: string | null;
  type: "income" | "expense" | "goal_transfer";
  amount: string;
  currency?: string | null;
  item?: string | null;
  tx_date: string;
  deleted_at?: string | null;
}

export interface AlertCategoryInput {
  id: string;
  system_key: string | null;
  name: string;
  is_custom_name: boolean;
}

export interface UnusualAlertCandidate {
  alertKey: string;
  ruleType: UnusualAlertRuleType;
  patternKey: string;
  categoryId: string | null;
  transactionId: string | null;
  localDate: string;
  monthKey: string;
  amountDecimal: string;
  baselineDecimal: string;
  percentAbove: number;
  reasonKey: string;
  reasonParams: Record<string, string | number>;
  title: string;
  body: string;
  link: string;
}

interface SensitivityThresholds {
  dailySigma: number;
  singleMultiplier: number;
  categoryRatio: number;
  minDailyActiveSamples: number;
}

export const SENSITIVITY_CONFIG: Record<
  UnusualAlertSensitivity,
  SensitivityThresholds
> = {
  high: {
    dailySigma: 1.5,
    singleMultiplier: 2.5,
    categoryRatio: 1.25,
    minDailyActiveSamples: 5,
  },
  medium: {
    dailySigma: 2.0,
    singleMultiplier: 3.0,
    categoryRatio: 1.5,
    minDailyActiveSamples: 7,
  },
  low: {
    dailySigma: 2.5,
    singleMultiplier: 4.0,
    categoryRatio: 2.0,
    minDailyActiveSamples: 10,
  },
};

const USER_PAGE_SIZE = 100;
const USER_BATCH_CONCURRENCY = 10;
const MAX_CRON_EXECUTION_MS = 20_000;

export function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d + deltaDays);
  return new Date(utc).toISOString().slice(0, 10);
}

export function diffCalendarDays(laterIso: string, earlierIso: string): number {
  const [y1, m1, d1] = laterIso.split("-").map(Number);
  const [y2, m2, d2] = earlierIso.split("-").map(Number);
  const ms = Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2);
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

function computeMedianMinor(sortedAsc: bigint[]): bigint {
  const len = sortedAsc.length;
  if (len === 0) return BigInt(0);
  const mid = Math.floor(len / 2);
  if (len % 2 === 1) return sortedAsc[mid]!;
  return (sortedAsc[mid - 1]! + sortedAsc[mid]!) / BigInt(2);
}

/**
 * Pure deterministic rule-based unusual spending detector (zero AI).
 * Strictly evaluates only transactions authored by `userId` and requires at least
 * 14 days of user history before returning any alerts.
 */
export function detectUnusualSpendingCandidates({
  userId,
  targetDate,
  earliestDate,
  transactions,
  categories,
  suppressedPatterns = new Set<string>(),
  sensitivity = "medium",
  currency = "INR",
  numberFormat = "auto",
  locale = "en",
}: {
  userId: string;
  targetDate: string;
  earliestDate?: string | null;
  transactions: AlertTxInput[];
  categories: AlertCategoryInput[];
  suppressedPatterns?: ReadonlySet<string>;
  sensitivity?: UnusualAlertSensitivity;
  currency?: string;
  numberFormat?: NumberFormatMode;
  locale?: AppLocale;
}): UnusualAlertCandidate[] {
  const ownNonDeleted = transactions.filter(
    (t) => !t.deleted_at && (!t.user_id || t.user_id === userId)
  );
  const ownExpenses = ownNonDeleted.filter(
    (t) => t.type === "expense" && t.tx_date <= targetDate
  );

  // Derive earliest history date purely from user's own rows
  let effectiveEarliest = earliestDate ?? null;
  for (const t of ownNonDeleted) {
    if (!effectiveEarliest || t.tx_date < effectiveEarliest) {
      effectiveEarliest = t.tx_date;
    }
  }
  if (!effectiveEarliest) return [];

  const historyDays = diffCalendarDays(targetDate, effectiveEarliest);
  if (historyDays < 14) {
    return [];
  }

  const thresholds = SENSITIVITY_CONFIG[sensitivity] ?? SENSITIVITY_CONFIG.medium;
  const catLabelById = new Map<string, string>();
  for (const c of categories) {
    catLabelById.set(c.id, resolveCategoryLabel(c, locale));
  }
  const fallbackCatLabel = translate(locale, "categories.others");
  const getCatLabel = (catId: string | null) =>
    (catId && catLabelById.get(catId)) || fallbackCatLabel;

  const candidates: UnusualAlertCandidate[] = [];
  const monthKey = targetDate.slice(0, 7);
  const [yr, mo] = monthKey.split("-").map(Number);
  const monthStart = `${monthKey}-01`;
  const monthEnd = `${monthKey}-${String(daysInMonth(yr, mo)).padStart(2, "0")}`;

  // ------------------------------------------------------------------
  // RULE 1: Daily total above (mean + k * standard deviations) over last 60 days
  // ------------------------------------------------------------------
  const dailyPatternKey = "daily_spike:global";
  if (!suppressedPatterns.has(dailyPatternKey)) {
    const windowStart = (() => {
      const lookback = shiftIsoDateDays(targetDate, -60);
      return effectiveEarliest > lookback ? effectiveEarliest : lookback;
    })();
    const windowEnd = shiftIsoDateDays(targetDate, -1);

    const byDayMinor = new Map<string, bigint>();
    let todayMinor = BigInt(0);

    for (const t of ownExpenses) {
      const minor = parseDecimalMoneyToMinor(String(t.amount), t.currency || currency);
      if (t.tx_date === targetDate) {
        todayMinor += minor;
      } else if (t.tx_date >= windowStart && t.tx_date <= windowEnd) {
        byDayMinor.set(t.tx_date, (byDayMinor.get(t.tx_date) ?? BigInt(0)) + minor);
      }
    }

    if (todayMinor > BigInt(0) && windowStart <= windowEnd) {
      const spanDays = Math.min(60, diffCalendarDays(targetDate, windowStart));
      const dailyValues: number[] = [];
      let activeDays = 0;

      for (let i = 1; i <= spanDays; i += 1) {
        const d = shiftIsoDateDays(targetDate, -i);
        if (d < windowStart) break;
        const valMinor = byDayMinor.get(d) ?? BigInt(0);
        if (valMinor > BigInt(0)) activeDays += 1;
        dailyValues.push(Number(valMinor));
      }

      if (dailyValues.length >= 14 && activeDays >= thresholds.minDailyActiveSamples) {
        const n = dailyValues.length;
        const mean = dailyValues.reduce((acc, v) => acc + v, 0) / n;
        const variance =
          dailyValues.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / n;
        const stdDev = Math.sqrt(variance);
        const cutoff = stdDev > 0 ? mean + thresholds.dailySigma * stdDev : mean * 1.5;

        const todayNum = Number(todayMinor);
        if (mean > 0 && todayNum > cutoff && todayNum >= mean * 1.2) {
          const avgMinor = BigInt(Math.max(1, Math.round(mean)));
          const pctAbove = Math.max(1, Math.round(((todayNum - mean) * 100) / mean));
          const amountDecimal = minorToDecimalString(todayMinor, currency);
          const baselineDecimal = minorToDecimalString(avgMinor, currency);
          const amountFmt = formatCurrency(amountDecimal, {
            currency,
            numberFormat,
            locale,
          });
          const avgFmt = formatCurrency(baselineDecimal, {
            currency,
            numberFormat,
            locale,
          });
          const reasonParams = {
            amount: amountFmt,
            average: avgFmt,
            pct: pctAbove,
          };

          candidates.push({
            alertKey: `unusual:daily:${targetDate}`,
            ruleType: "daily_spike",
            patternKey: dailyPatternKey,
            categoryId: null,
            transactionId: null,
            localDate: targetDate,
            monthKey,
            amountDecimal,
            baselineDecimal,
            percentAbove: pctAbove,
            reasonKey: "alerts.reasons.dailySpike",
            reasonParams,
            title: translate(locale, "alerts.titles.dailySpike"),
            body: translate(locale, "alerts.reasons.dailySpike", reasonParams),
            link: `/history?startDate=${targetDate}&endDate=${targetDate}&type=expense`,
          });
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // RULE 2: Single expense far above category's typical amount (median)
  // ------------------------------------------------------------------
  const singleBaselineStart = shiftIsoDateDays(targetDate, -90);
  const todayExpenses = ownExpenses
    .filter((t) => t.tx_date === targetDate)
    .sort((a, b) => {
      const am = parseDecimalMoneyToMinor(String(a.amount), a.currency || currency);
      const bm = parseDecimalMoneyToMinor(String(b.amount), b.currency || currency);
      return bm === am ? 0 : bm > am ? 1 : -1;
    });

  const flaggedSingleCatToday = new Set<string>();
  for (const tx of todayExpenses) {
    const catKey = tx.category_id ?? "others";
    if (flaggedSingleCatToday.has(catKey)) continue;
    const patternKey = `single_expense:${catKey}`;
    if (suppressedPatterns.has(patternKey)) continue;

    const priorSameCat = ownExpenses
      .filter(
        (p) =>
          p.id !== tx.id &&
          (p.category_id ?? "others") === catKey &&
          p.tx_date >= singleBaselineStart &&
          p.tx_date < targetDate
      )
      .map((p) => parseDecimalMoneyToMinor(String(p.amount), p.currency || currency))
      .sort((a, b) => (a === b ? 0 : a < b ? -1 : 1));

    if (priorSameCat.length < 3) continue;

    const typicalMinor = computeMedianMinor(priorSameCat);
    if (typicalMinor <= BigInt(0)) continue;

    const txMinor = parseDecimalMoneyToMinor(
      String(tx.amount),
      tx.currency || currency
    );
    const multScaled = BigInt(Math.round(thresholds.singleMultiplier * 100));
    if (txMinor * BigInt(100) < typicalMinor * multScaled) continue;

    const pctAbove = Math.max(
      1,
      Math.round(Number(((txMinor - typicalMinor) * BigInt(100)) / typicalMinor))
    );
    const catLabel = getCatLabel(tx.category_id);
    const itemLabel = tx.item?.trim() || catLabel;
    const amountDecimal = minorToDecimalString(txMinor, currency);
    const baselineDecimal = minorToDecimalString(typicalMinor, currency);
    const amountFmt = formatCurrency(amountDecimal, {
      currency,
      numberFormat,
      locale,
    });
    const typicalFmt = formatCurrency(baselineDecimal, {
      currency,
      numberFormat,
      locale,
    });
    const reasonParams = {
      item: itemLabel,
      category: catLabel,
      amount: amountFmt,
      typical: typicalFmt,
      pct: pctAbove,
    };

    const qCat = tx.category_id
      ? `&categoryId=${encodeURIComponent(tx.category_id)}`
      : "";
    candidates.push({
      alertKey: `unusual:tx:${tx.id}`,
      ruleType: "single_expense",
      patternKey,
      categoryId: tx.category_id,
      transactionId: tx.id,
      localDate: targetDate,
      monthKey,
      amountDecimal,
      baselineDecimal,
      percentAbove: pctAbove,
      reasonKey: "alerts.reasons.singleExpense",
      reasonParams,
      title: translate(locale, "alerts.titles.singleExpense"),
      body: translate(locale, "alerts.reasons.singleExpense", reasonParams),
      link: `/history?startDate=${tx.tx_date}&endDate=${tx.tx_date}${qCat}&type=expense`,
    });
    flaggedSingleCatToday.add(catKey);
  }

  // ------------------------------------------------------------------
  // RULE 3: Category > 50% (medium) above its 3-month average
  // ------------------------------------------------------------------
  const prevMonths = [
    shiftMonthKey(monthKey, -1),
    shiftMonthKey(monthKey, -2),
    shiftMonthKey(monthKey, -3),
  ];
  const earliestMonthKey = effectiveEarliest.slice(0, 7);
  const activePriorMonths = prevMonths.filter((mk) => mk >= earliestMonthKey);

  if (activePriorMonths.length >= 1) {
    const priorMonthSet = new Set(activePriorMonths);
    const curCatMinor = new Map<string, bigint>();
    const priorCatMinor = new Map<string, bigint>();
    const realCatIdByKey = new Map<string, string | null>();

    for (const t of ownExpenses) {
      const m = t.tx_date.slice(0, 7);
      const catKey = t.category_id ?? "others";
      realCatIdByKey.set(catKey, t.category_id);
      const minor = parseDecimalMoneyToMinor(String(t.amount), t.currency || currency);
      if (m === monthKey) {
        curCatMinor.set(catKey, (curCatMinor.get(catKey) ?? BigInt(0)) + minor);
      } else if (priorMonthSet.has(m)) {
        priorCatMinor.set(catKey, (priorCatMinor.get(catKey) ?? BigInt(0)) + minor);
      }
    }

    const ratioScaled = BigInt(Math.round(thresholds.categoryRatio * 100));
    const denom = BigInt(activePriorMonths.length);

    for (const [catKey, curMinor] of curCatMinor.entries()) {
      const patternKey = `category_spike:${catKey}`;
      if (suppressedPatterns.has(patternKey)) continue;

      const priorTotal = priorCatMinor.get(catKey) ?? BigInt(0);
      if (priorTotal <= BigInt(0)) continue;

      const avgMinor = priorTotal / denom;
      if (avgMinor <= BigInt(0)) continue;

      // Strictly greater than threshold (e.g. > 50% above 3-month average)
      if (curMinor * BigInt(100) <= avgMinor * ratioScaled) continue;

      const pctAbove = Math.max(
        1,
        Math.round(Number(((curMinor - avgMinor) * BigInt(100)) / avgMinor))
      );
      const realCatId = realCatIdByKey.get(catKey) ?? null;
      const catLabel = getCatLabel(realCatId);
      const amountDecimal = minorToDecimalString(curMinor, currency);
      const baselineDecimal = minorToDecimalString(avgMinor, currency);
      const currentFmt = formatCurrency(amountDecimal, {
        currency,
        numberFormat,
        locale,
      });
      const avgFmt = formatCurrency(baselineDecimal, {
        currency,
        numberFormat,
        locale,
      });
      const reasonParams = {
        category: catLabel,
        pct: pctAbove,
        current: currentFmt,
        average: avgFmt,
      };
      const qCat = realCatId ? `&categoryId=${encodeURIComponent(realCatId)}` : "";

      candidates.push({
        alertKey: `unusual:cat:${catKey}:${monthKey}`,
        ruleType: "category_spike",
        patternKey,
        categoryId: realCatId,
        transactionId: null,
        localDate: targetDate,
        monthKey,
        amountDecimal,
        baselineDecimal,
        percentAbove: pctAbove,
        reasonKey: "alerts.reasons.categorySpike",
        reasonParams,
        title: translate(locale, "alerts.titles.categorySpike", { category: catLabel }),
        body: translate(locale, "alerts.reasons.categorySpike", reasonParams),
        link: `/history?startDate=${monthStart}&endDate=${monthEnd}${qCat}&type=expense`,
      });
    }
  }

  return candidates;
}

interface AlertUserSettingsRow {
  user_id: string;
  language: string | null;
  currency: string | null;
  number_format: string | null;
  timezone: string | null;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  telegram_enabled: boolean | null;
  telegram_chat_id: string | null;
  unusual_alerts_enabled: boolean | null;
  unusual_alert_sensitivity: string | null;
  unusual_alerts_push_enabled: boolean | null;
}

/**
 * Evaluates and dispatches unusual spending alerts for one user (user-scoped only).
 * Deduplicates across both save-time triggers and cron runs via `alert_dispatch_log`.
 */
export async function evaluateUserUnusualSpendingAlerts(
  supabase: SupabaseClient,
  userId: string,
  nowUtc = new Date(),
  preloadedSettings?: AlertUserSettingsRow | null,
  targetDateOverride?: string
): Promise<{ alertsCreated: number; pushed: number }> {
  let settingsRow = preloadedSettings ?? null;
  if (!settingsRow) {
    const { data } = await supabase
      .from("settings")
      .select(
        "user_id, language, currency, number_format, timezone, quiet_hours_start, quiet_hours_end, telegram_enabled, telegram_chat_id, unusual_alerts_enabled, unusual_alert_sensitivity, unusual_alerts_push_enabled"
      )
      .eq("user_id", userId)
      .maybeSingle();
    settingsRow = (data as AlertUserSettingsRow | null) ?? null;
  }

  if (!settingsRow || settingsRow.unusual_alerts_enabled === false) {
    return { alertsCreated: 0, pushed: 0 };
  }

  const locale: AppLocale = normalizeLocale(settingsRow.language);
  const currency = settingsRow.currency ?? "INR";
  const numberFormat = (settingsRow.number_format ?? "auto") as NumberFormatMode;
  const sensitivity = (
    settingsRow.unusual_alert_sensitivity === "low" ||
    settingsRow.unusual_alert_sensitivity === "high"
      ? settingsRow.unusual_alert_sensitivity
      : "medium"
  ) as UnusualAlertSensitivity;

  const clock = getLocalClockInTimezone(nowUtc, settingsRow.timezone);
  const targetDate =
    targetDateOverride && targetDateOverride <= clock.localDate
      ? targetDateOverride
      : clock.localDate;
  const earliestLookback = shiftIsoDateDays(
    `${shiftMonthKey(targetDate.slice(0, 7), -3)}-01`,
    0
  );

  const [earliestRes, recentTxRes, catsRes, feedbackRes] = await Promise.all([
    supabase
      .from("transactions")
      .select("tx_date")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("tx_date", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("transactions")
      .select(
        "id, user_id, category_id, type, amount, currency, item, tx_date, deleted_at"
      )
      .eq("user_id", userId)
      .eq("type", "expense")
      .is("deleted_at", null)
      .gte("tx_date", earliestLookback)
      .lte("tx_date", targetDate),
    supabase
      .from("categories")
      .select("id, system_key, name, is_custom_name")
      .eq("user_id", userId),
    supabase.from("unusual_alert_feedback").select("pattern_key").eq("user_id", userId),
  ]);

  const earliestDate = (earliestRes.data?.tx_date as string | undefined) ?? null;
  if (!earliestDate || diffCalendarDays(targetDate, earliestDate) < 14) {
    return { alertsCreated: 0, pushed: 0 };
  }

  const suppressedPatterns = new Set<string>(
    (feedbackRes.data ?? []).map((f) => String(f.pattern_key))
  );

  const candidates = detectUnusualSpendingCandidates({
    userId,
    targetDate,
    earliestDate,
    transactions: (recentTxRes.data ?? []) as AlertTxInput[],
    categories: (catsRes.data ?? []) as AlertCategoryInput[],
    suppressedPatterns,
    sensitivity,
    currency,
    numberFormat,
    locale,
  });

  if (candidates.length === 0) {
    return { alertsCreated: 0, pushed: 0 };
  }

  const quietNow = isInQuietHours(
    clock.minutesOfDay,
    settingsRow.quiet_hours_start,
    settingsRow.quiet_hours_end
  );
  const pushAllowed = settingsRow.unusual_alerts_push_enabled !== false && !quietNow;

  let alertsCreated = 0;
  let pushed = 0;

  for (const c of candidates) {
    // Claim dedupe slot atomically first
    const { error: claimErr } = await supabase.from("alert_dispatch_log").insert({
      user_id: userId,
      alert_key: c.alertKey,
      local_date: targetDate,
    });
    if (claimErr) continue;

    const { data: notif } = await supabase
      .from("notifications")
      .insert({
        user_id: userId,
        type: "unusual_spending",
        title: c.title,
        body: c.body,
        link: c.link,
      })
      .select("id")
      .single();

    const { error: alertErr } = await supabase.from("unusual_alerts").insert({
      user_id: userId,
      alert_key: c.alertKey,
      rule_type: c.ruleType,
      pattern_key: c.patternKey,
      category_id: c.categoryId,
      transaction_id: c.transactionId,
      notification_id: notif?.id ?? null,
      local_date: c.localDate,
      month_key: c.monthKey,
      amount: c.amountDecimal,
      baseline_amount: c.baselineDecimal,
      percent_above: c.percentAbove,
      reason_key: c.reasonKey,
      reason_params: c.reasonParams,
      title: c.title,
      body: c.body,
      link: c.link,
      status: "active",
    });

    if (!alertErr) {
      alertsCreated += 1;
    }

    if (pushAllowed) {
      const pushRes = await dispatchWebPushForUser(supabase, userId, {
        title: c.title,
        body: c.body,
        url: c.link,
        tag: c.alertKey,
      });
      if (pushRes.sent > 0) {
        pushed += pushRes.sent;
      } else if (settingsRow.telegram_enabled && settingsRow.telegram_chat_id) {
        await sendTelegramMessage(
          settingsRow.telegram_chat_id,
          `${c.title}\n${c.body}`
        );
      }
    }
  }

  return { alertsCreated, pushed };
}

/**
 * Batched scheduled runner invoked by /api/cron/unusual-alerts (protected by CRON_SECRET).
 * Guards total execution under 25 seconds so serverless cron calls never time out.
 */
export async function runUnusualSpendingAlertsCron(
  adminSupabase: SupabaseClient,
  nowUtc = new Date()
): Promise<{
  checkedUsers: number;
  alertsCreated: number;
  pushSent: number;
  stoppedEarly: boolean;
}> {
  const startedAt = Date.now();
  let checkedUsers = 0;
  let alertsCreated = 0;
  let pushSent = 0;
  let stoppedEarly = false;
  let offset = 0;

  while (true) {
    if (Date.now() - startedAt >= MAX_CRON_EXECUTION_MS) {
      stoppedEarly = true;
      break;
    }

    const { data: rows, error } = await adminSupabase
      .from("settings")
      .select(
        "user_id, language, currency, number_format, timezone, quiet_hours_start, quiet_hours_end, telegram_enabled, telegram_chat_id, unusual_alerts_enabled, unusual_alert_sensitivity, unusual_alerts_push_enabled"
      )
      .eq("unusual_alerts_enabled", true)
      .order("user_id", { ascending: true })
      .range(offset, offset + USER_PAGE_SIZE - 1);

    if (error || !rows || rows.length === 0) break;

    const users = rows as AlertUserSettingsRow[];
    for (let i = 0; i < users.length; i += USER_BATCH_CONCURRENCY) {
      if (Date.now() - startedAt >= MAX_CRON_EXECUTION_MS) {
        stoppedEarly = true;
        break;
      }
      const chunk = users.slice(i, i + USER_BATCH_CONCURRENCY);
      const results = await Promise.all(
        chunk.map((u) =>
          evaluateUserUnusualSpendingAlerts(adminSupabase, u.user_id, nowUtc, u)
        )
      );
      checkedUsers += chunk.length;
      for (const r of results) {
        alertsCreated += r.alertsCreated;
        pushSent += r.pushed;
      }
    }

    if (stoppedEarly || rows.length < USER_PAGE_SIZE) break;
    offset += USER_PAGE_SIZE;
  }

  return { checkedUsers, alertsCreated, pushSent, stoppedEarly };
}
