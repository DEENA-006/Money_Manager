import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const [listRes, countRes, activeUnusualRes] = await Promise.all([
    supabase
      .from("notifications")
      .select("id, type, title, body, link, read_at, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .is("read_at", null),
    supabase
      .from("unusual_alerts")
      .select("id, notification_id, status")
      .eq("user_id", user.id)
      .eq("status", "active")
      .not("notification_id", "is", null),
  ]);

  if (listRes.error || countRes.error) {
    return NextResponse.json(
      { error: "Unable to load notifications" },
      { status: 500 }
    );
  }

  const alertByNotifId = new Map<string, string>();
  for (const row of activeUnusualRes.data ?? []) {
    if (row.notification_id) {
      alertByNotifId.set(String(row.notification_id), String(row.id));
    }
  }

  const notifications = (listRes.data ?? []).map((n) => ({
    ...n,
    unusual_alert_id: alertByNotifId.get(String(n.id)) ?? null,
  }));

  return NextResponse.json({
    notifications,
    unreadCount: countRes.count ?? 0,
  });
}
