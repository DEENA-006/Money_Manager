import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { shiftMonthKey } from "@/lib/dashboard/aggregations";
import {
  sendMonthlyReportForUser,
  type MonthlyEmailSettingsRow,
} from "@/lib/reports/email-monthly";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";

export async function POST() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "report_test_email", 5, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const { data: settingsRow } = await supabase
    .from("settings")
    .select(
      "user_id, language, currency, number_format, timezone, week_start_day, monthly_report_email_enabled"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  const tz =
    (settingsRow?.timezone as string | undefined) ?? APP_CONFIG.defaultTimezone;
  const localToday = getLocalDateKeyInTimezone(new Date(), tz);
  const previousMonthKey = shiftMonthKey(localToday.slice(0, 7), -1);

  const resolvedSettings: MonthlyEmailSettingsRow = {
    user_id: user.id,
    language: (settingsRow?.language as string | null) ?? APP_CONFIG.defaultLanguage,
    currency: (settingsRow?.currency as string | null) ?? APP_CONFIG.defaultCurrency,
    number_format: (settingsRow?.number_format as string | null) ?? "auto",
    timezone: tz,
    week_start_day: (settingsRow?.week_start_day as string | null) ?? "monday",
    monthly_report_email_enabled: Boolean(settingsRow?.monthly_report_email_enabled),
  };

  const result = await sendMonthlyReportForUser({
    supabase,
    userId: user.id,
    recipientEmail: user.email ?? null,
    settings: resolvedSettings,
    reportMonthKey: previousMonthKey,
    dedupe: false,
  });

  if (!result.sent) {
    const status =
      result.reason === "missing_api_key"
        ? 503
        : result.reason === "missing_email"
          ? 400
          : 502;
    return NextResponse.json(
      {
        error: result.reason ?? "send_failed",
        reportMonth: previousMonthKey,
      },
      { status }
    );
  }

  return NextResponse.json({
    ok: true,
    reportMonth: previousMonthKey,
    messageId: result.messageId ?? null,
  });
}
