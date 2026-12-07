import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { getLocalDateKeyInTimezone } from "@/lib/datetime/timezone";
import { fetchAnalyticsPeriodPayload } from "@/lib/analytics/server-summary";
import type { WeekStartDay } from "@/lib/dashboard/aggregations";
import { analyticsQuerySchema } from "@/lib/validation/phase3";

export async function GET(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const parsed = analyticsQuerySchema.safeParse({
    mode: searchParams.get("mode") ?? undefined,
    anchor: searchParams.get("anchor") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid analytics query parameters" },
      { status: 400 }
    );
  }

  const { data: settings } = await supabase
    .from("settings")
    .select("timezone, week_start_day")
    .eq("user_id", user.id)
    .maybeSingle();

  const timezone = settings?.timezone ?? APP_CONFIG.defaultTimezone;
  const weekStartDay = (settings?.week_start_day ?? "monday") as WeekStartDay;
  const anchorDate =
    parsed.data.anchor ?? getLocalDateKeyInTimezone(new Date(), timezone);

  const payload = await fetchAnalyticsPeriodPayload(supabase, {
    mode: parsed.data.mode,
    anchorDate,
    timezone,
    weekStartDay,
  });

  if (!payload) {
    return NextResponse.json(
      {
        error: "Analytics views unavailable",
        code: "ANALYTICS_VIEWS_MISSING",
      },
      { status: 503 }
    );
  }

  return NextResponse.json({
    mode: parsed.data.mode,
    anchorDate,
    ...payload,
  });
}
