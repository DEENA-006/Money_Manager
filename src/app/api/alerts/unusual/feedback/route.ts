import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { unusualAlertFeedbackSchema } from "@/lib/validation/phase7";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = unusualAlertFeedbackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid alert feedback payload" },
      { status: 400 }
    );
  }

  const { alertId, notificationId, action } = parsed.data;

  let query = supabase.from("unusual_alerts").select("*").eq("user_id", user.id);
  if (alertId) {
    query = query.eq("id", alertId);
  } else if (notificationId) {
    query = query.eq("notification_id", notificationId);
  }

  const { data: alertRow, error: fetchErr } = await query.maybeSingle();
  if (fetchErr || !alertRow) {
    return NextResponse.json(
      { error: "Alert not found" },
      { status: fetchErr ? 500 : 404 }
    );
  }

  const nowIso = new Date().toISOString();

  if (action === "normal") {
    const { error: fbErr } = await supabase.from("unusual_alert_feedback").upsert(
      {
        user_id: user.id,
        pattern_key: alertRow.pattern_key,
        rule_type: alertRow.rule_type,
        category_id: alertRow.category_id,
        learned_threshold: alertRow.amount,
        updated_at: nowIso,
      },
      { onConflict: "user_id,pattern_key" }
    );

    if (fbErr) {
      return NextResponse.json(
        { error: "Unable to save alert feedback" },
        { status: 500 }
      );
    }

    const { data: clearedRows } = await supabase
      .from("unusual_alerts")
      .update({ status: "normal", resolved_at: nowIso })
      .eq("user_id", user.id)
      .eq("pattern_key", alertRow.pattern_key)
      .eq("status", "active")
      .select("id, notification_id");

    const notifIds = (clearedRows ?? [])
      .map((r) => r.notification_id as string | null)
      .filter((id): id is string => Boolean(id));
    if (alertRow.notification_id && !notifIds.includes(alertRow.notification_id)) {
      notifIds.push(alertRow.notification_id);
    }
    if (notifIds.length > 0) {
      await supabase
        .from("notifications")
        .update({ read_at: nowIso })
        .eq("user_id", user.id)
        .in("id", notifIds)
        .is("read_at", null);
    }

    return NextResponse.json({
      ok: true,
      action,
      alertId: alertRow.id,
      patternKey: alertRow.pattern_key,
    });
  }

  await supabase
    .from("unusual_alerts")
    .update({ status: "dismissed", resolved_at: nowIso })
    .eq("id", alertRow.id)
    .eq("user_id", user.id);

  if (alertRow.notification_id) {
    await supabase
      .from("notifications")
      .update({ read_at: nowIso })
      .eq("id", alertRow.notification_id)
      .eq("user_id", user.id)
      .is("read_at", null);
  }

  return NextResponse.json({
    ok: true,
    action,
    alertId: alertRow.id,
  });
}
