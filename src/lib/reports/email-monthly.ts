import type { SupabaseClient } from "@supabase/supabase-js";
import { APP_CONFIG, type AppLocale } from "@/config/app";
import { canUseScheduledMonthlyReportEmail } from "@/lib/account/plan";
import { normalizeLocale, translate } from "@/lib/i18n";
import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import { shiftMonthKey } from "@/lib/dashboard/aggregations";
import { generateStudioReportPdfBuffer } from "@/lib/export/reports";
import { registerNodePdfFontLoader } from "@/lib/export/node-font-loader";

registerNodePdfFontLoader();
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import type { LocalCategory, LocalTransaction } from "@/lib/offline/db";
import { daysInMonth } from "@/lib/recurring/schedule";
import { getLocalClockInTimezone } from "@/lib/reminders/scheduler";
import { buildStudioReport } from "@/lib/reports/reports";

const DEFAULT_FROM_EMAIL =
  process.env.RESEND_FROM_EMAIL?.trim() || "Money Manager <reports@resend.dev>";
const USER_PAGE_SIZE = 100;
const BATCH_CONCURRENCY = 5;
const MAX_EXECUTION_MS = 20_000;

export interface MonthlyEmailSettingsRow {
  user_id: string;
  language: string | null;
  currency: string | null;
  number_format: string | null;
  timezone: string | null;
  week_start_day: string | null;
  monthly_report_email_enabled: boolean | null;
}

export interface EmailSendResult {
  sent: boolean;
  reason?:
    "missing_api_key" | "send_failed" | "already_sent" | "not_due" | "missing_email";
  statusCode?: number;
  messageId?: string;
}

export type ResendEmailSender = (params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  pdfFilename: string;
  pdfBase64: string;
}) => Promise<{ ok: boolean; statusCode: number; id?: string }>;

/**
 * Checks whether the given UTC timestamp falls on the 1st of the local month
 * between 09:00 and 09:59 in the user's configured timezone.
 */
export function isMonthlyReportWindowDue(
  utcDate: Date,
  timezone?: string | null
): { due: boolean; localDate: string; previousMonthKey: string } {
  const clock = getLocalClockInTimezone(utcDate, timezone);
  const currentMonthKey = clock.localDate.slice(0, 7);
  const previousMonthKey = shiftMonthKey(currentMonthKey, -1);
  const isFirstDayOfMonth = clock.localDate.endsWith("-01");
  const isNineAmHour = clock.hour === 9;

  return {
    due: isFirstDayOfMonth && isNineAmHour,
    localDate: clock.localDate,
    previousMonthKey,
  };
}

export function getMonthDateBounds(monthKey: string): {
  dateFrom: string;
  dateTo: string;
} {
  const [y, m] = monthKey.split("-").map(Number);
  return {
    dateFrom: `${monthKey}-01`,
    dateTo: `${monthKey}-${String(daysInMonth(y, m)).padStart(2, "0")}`,
  };
}

export async function sendResendEmailWithPdf(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  pdfFilename: string;
  pdfBase64: string;
}): Promise<{ ok: boolean; statusCode: number; id?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, statusCode: 503 };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: DEFAULT_FROM_EMAIL,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text,
      attachments: [
        {
          filename: params.pdfFilename,
          content: params.pdfBase64,
        },
      ],
    }),
  });

  if (!res.ok) {
    return { ok: false, statusCode: res.status };
  }

  const body = (await res.json().catch(() => ({}))) as { id?: string };
  return { ok: true, statusCode: res.status, id: body.id };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Builds the localized previous-month PDF & email and delivers via Resend,
 * with idempotent deduplication in monthly_report_dispatch_log when `dedupe` is enabled.
 */
export async function sendMonthlyReportForUser(params: {
  supabase: SupabaseClient;
  userId: string;
  recipientEmail: string | null;
  settings: MonthlyEmailSettingsRow;
  reportMonthKey: string;
  dedupe: boolean;
  emailSender?: ResendEmailSender;
}): Promise<EmailSendResult> {
  const {
    supabase,
    userId,
    recipientEmail,
    settings,
    reportMonthKey,
    dedupe,
    emailSender = sendResendEmailWithPdf,
  } = params;

  if (!recipientEmail) {
    return { sent: false, reason: "missing_email" };
  }

  if (dedupe) {
    const { data: existingLog } = await supabase
      .from("monthly_report_dispatch_log")
      .select("id")
      .eq("user_id", userId)
      .eq("report_month", reportMonthKey)
      .maybeSingle();

    if (existingLog) {
      return { sent: false, reason: "already_sent" };
    }
  }

  const locale: AppLocale = normalizeLocale(settings.language);
  const currency = settings.currency ?? APP_CONFIG.defaultCurrency;
  const numberFormat = (settings.number_format ?? "auto") as NumberFormatMode;
  const { dateFrom, dateTo } = getMonthDateBounds(reportMonthKey);

  // Pull previous 6 months so trend & pivot table in PDF match screen identically
  const sixMonthStart = `${shiftMonthKey(reportMonthKey, -5)}-01`;

  const [txRes, catRes, budgetsRes, goalsRes] = await Promise.all([
    supabase
      .from("transactions")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("tx_date", sixMonthStart)
      .lte("tx_date", dateTo)
      .order("tx_date", { ascending: false }),
    supabase.from("categories").select("*").eq("user_id", userId),
    supabase.from("budgets").select("*").eq("user_id", userId).eq("period", "monthly"),
    supabase
      .from("savings_goals")
      .select("*")
      .eq("user_id", userId)
      .is("archived_at", null),
  ]);

  const uncategorizedLabel = translate(locale, "categories.others");
  const report = buildStudioReport({
    transactions: (txRes.data ?? []) as LocalTransaction[],
    categories: (catRes.data ?? []) as LocalCategory[],
    budgets: (budgetsRes.data ?? []) as BudgetRecord[],
    goals: (goalsRes.data ?? []) as SavingsGoalRecord[],
    viewerUserId: userId,
    filters: {
      tab: "month",
      dateFrom,
      dateTo,
      categoryIds: [],
      needWant: "all",
      memberId: "me",
      txType: "all",
    },
    currency,
    locale,
    uncategorizedLabel,
    weekStartDay:
      (settings.week_start_day as "sunday" | "monday" | "saturday") ?? "monday",
  });

  const pdfBuffer = await generateStudioReportPdfBuffer({
    report,
    currency,
    numberFormat,
    locale,
    title: `Money Manager Monthly Report (${reportMonthKey})`,
  });
  const pdfBase64 = Buffer.from(pdfBuffer).toString("base64");

  const incomeStr = formatCurrency(report.totals.incomeDecimal, {
    currency,
    numberFormat,
    locale,
  });
  const expenseStr = formatCurrency(report.totals.expenseDecimal, {
    currency,
    numberFormat,
    locale,
  });
  const balanceStr = formatCurrency(report.totals.balanceDecimal, {
    currency,
    numberFormat,
    locale,
  });

  const subject = translate(locale, "reports.monthlyEmailSubject", {
    month: reportMonthKey,
  });
  const topCat = report.categoryBreakdown[0];
  const topCategoryLine = topCat
    ? `${topCat.label}: ${formatCurrency(topCat.amountDecimal, {
        currency,
        numberFormat,
        locale,
      })} (${topCat.percentage}%)`
    : translate(locale, "reports.noExpensesInPeriod");

  const html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;padding:20px;color:#112217;">
      <h2 style="margin:0 0 8px;">${escapeHtml(subject)}</h2>
      <p style="margin:0 0 16px;color:#4B5C52;">${escapeHtml(
        translate(locale, "reports.monthlyEmailIntro", { month: reportMonthKey })
      )}</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
        <tr><td style="padding:8px;border-bottom:1px solid #d6e0d9;">${escapeHtml(
          translate(locale, "analytics.incomeLabel")
        )}</td><td style="padding:8px;border-bottom:1px solid #d6e0d9;text-align:right;font-weight:700;">${escapeHtml(
          incomeStr
        )}</td></tr>
        <tr><td style="padding:8px;border-bottom:1px solid #d6e0d9;">${escapeHtml(
          translate(locale, "analytics.expenseLabel")
        )}</td><td style="padding:8px;border-bottom:1px solid #d6e0d9;text-align:right;font-weight:700;">${escapeHtml(
          expenseStr
        )}</td></tr>
        <tr><td style="padding:8px;border-bottom:1px solid #d6e0d9;">${escapeHtml(
          translate(locale, "analytics.balanceLabel")
        )}</td><td style="padding:8px;border-bottom:1px solid #d6e0d9;text-align:right;font-weight:700;">${escapeHtml(
          balanceStr
        )}</td></tr>
        <tr><td style="padding:8px;">${escapeHtml(
          translate(locale, "reports.topCategoryLabel")
        )}</td><td style="padding:8px;text-align:right;">${escapeHtml(
          topCategoryLine
        )}</td></tr>
      </table>
      <p style="font-size:12px;color:#4B5C52;">${escapeHtml(
        translate(locale, "reports.monthlyEmailPdfNote")
      )}</p>
    </div>
  `.trim();

  const text = `${subject}\n${translate(locale, "analytics.incomeLabel")}: ${incomeStr}\n${translate(
    locale,
    "analytics.expenseLabel"
  )}: ${expenseStr}\n${translate(locale, "analytics.balanceLabel")}: ${balanceStr}\n${translate(
    locale,
    "reports.topCategoryLabel"
  )}: ${topCategoryLine}`;

  const sendRes = await emailSender({
    to: recipientEmail,
    subject,
    html,
    text,
    pdfFilename: `money-manager-report-${reportMonthKey}.pdf`,
    pdfBase64,
  });

  if (!sendRes.ok) {
    if (dedupe) {
      try {
        await supabase.from("notification_delivery_logs").insert({
          user_id: userId,
          channel: "email",
          status: "failed",
        });
      } catch {
        // Non-fatal telemetry log
      }
    }
    return {
      sent: false,
      reason: sendRes.statusCode === 503 ? "missing_api_key" : "send_failed",
      statusCode: sendRes.statusCode,
    };
  }

  if (dedupe) {
    const { error: logError } = await supabase
      .from("monthly_report_dispatch_log")
      .insert({
        user_id: userId,
        report_month: reportMonthKey,
        recipient_email: recipientEmail,
        locale,
      });

    if (logError && logError.code !== "23505") {
      // Sent successfully; non-unique log insertion errors do not fail the dispatch response
    }
    try {
      await supabase.from("notification_delivery_logs").insert({
        user_id: userId,
        channel: "email",
        status: "sent",
      });
    } catch {
      // Non-fatal telemetry log
    }
  }

  return { sent: true, statusCode: sendRes.statusCode, messageId: sendRes.id };
}

export async function runMonthlyReportCron(params: {
  admin: SupabaseClient;
  now?: Date;
  maxDurationMs?: number;
  emailSender?: ResendEmailSender;
}): Promise<{
  checked: number;
  due: number;
  sent: number;
  skippedDuplicate: number;
  failed: number;
  timedOut: boolean;
}> {
  const startMs = Date.now();
  const maxDurationMs = params.maxDurationMs ?? MAX_EXECUTION_MS;
  const now = params.now ?? new Date();

  let offset = 0;
  let checked = 0;
  let due = 0;
  let sent = 0;
  let skippedDuplicate = 0;
  let failed = 0;
  let timedOut = false;

  while (true) {
    if (Date.now() - startMs >= maxDurationMs) {
      timedOut = true;
      break;
    }

    const { data: settingsBatch, error } = await params.admin
      .from("settings")
      .select(
        "user_id, language, currency, number_format, timezone, week_start_day, monthly_report_email_enabled"
      )
      .eq("monthly_report_email_enabled", true)
      .order("user_id", { ascending: true })
      .range(offset, offset + USER_PAGE_SIZE - 1);

    if (error || !settingsBatch || settingsBatch.length === 0) {
      break;
    }

    const rows = settingsBatch as MonthlyEmailSettingsRow[];
    for (let i = 0; i < rows.length; i += BATCH_CONCURRENCY) {
      if (Date.now() - startMs >= maxDurationMs) {
        timedOut = true;
        break;
      }

      const slice = rows.slice(i, i + BATCH_CONCURRENCY);
      await Promise.all(
        slice.map(async (row) => {
          checked += 1;
          const windowInfo = isMonthlyReportWindowDue(now, row.timezone);
          if (!windowInfo.due) return;

          const { data: profileRow } = await params.admin
            .from("profiles")
            .select("email, plan")
            .eq("user_id", row.user_id)
            .maybeSingle();

          if (!canUseScheduledMonthlyReportEmail(profileRow?.plan as string | null)) {
            return;
          }

          due += 1;

          let email =
            profileRow && typeof profileRow.email === "string"
              ? profileRow.email
              : null;

          if (!email) {
            const authRes = await params.admin.auth.admin
              .getUserById(row.user_id)
              .catch(() => null);
            email = authRes?.data?.user?.email ?? null;
          }

          const res = await sendMonthlyReportForUser({
            supabase: params.admin,
            userId: row.user_id,
            recipientEmail: email,
            settings: row,
            reportMonthKey: windowInfo.previousMonthKey,
            dedupe: true,
            emailSender: params.emailSender,
          });

          if (res.sent) sent += 1;
          else if (res.reason === "already_sent") skippedDuplicate += 1;
          else failed += 1;
        })
      );
    }

    if (timedOut || rows.length < USER_PAGE_SIZE) {
      break;
    }
    offset += USER_PAGE_SIZE;
  }

  return {
    checked,
    due,
    sent,
    skippedDuplicate,
    failed,
    timedOut,
  };
}
