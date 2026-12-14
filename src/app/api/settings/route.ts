import { NextResponse } from "next/server";
import { canUseScheduledMonthlyReportEmail } from "@/lib/account/plan";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { settingsPatchSchema } from "@/lib/validation/phase1";

function sanitizeSettingsRow(row: Record<string, unknown> | null) {
  if (!row) return null;
  const { telegram_chat_id, app_lock_pin_hash, ...rest } = row;
  return {
    ...rest,
    telegram_linked: Boolean(telegram_chat_id),
    app_lock_pin_set: Boolean(app_lock_pin_hash),
  };
}

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("settings")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Unable to load settings" }, { status: 500 });
  }

  return NextResponse.json({
    settings: sanitizeSettingsRow(data as Record<string, unknown> | null),
  });
}

export async function PATCH(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = settingsPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid settings input",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  if (parsed.data.monthly_report_email_enabled === true) {
    const { data: profileRow } = await supabase
      .from("profiles")
      .select("plan")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!canUseScheduledMonthlyReportEmail(profileRow?.plan as string | null)) {
      return NextResponse.json({ error: "plan_premium_required" }, { status: 403 });
    }
  }

  const updatePayload = {
    ...parsed.data,
    user_id: user.id,
  };

  const { data, error } = await supabase
    .from("settings")
    .upsert(updatePayload, { onConflict: "user_id" })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: "Unable to save settings" }, { status: 500 });
  }

  return NextResponse.json({
    settings: sanitizeSettingsRow(data as Record<string, unknown> | null),
  });
}
