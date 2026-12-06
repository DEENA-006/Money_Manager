import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const [listRes, countRes] = await Promise.all([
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
  ]);

  if (listRes.error || countRes.error) {
    return NextResponse.json(
      { error: "Unable to load notifications" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    notifications: listRes.data ?? [],
    unreadCount: countRes.count ?? 0,
  });
}
