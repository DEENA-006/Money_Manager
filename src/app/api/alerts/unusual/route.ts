import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("unusual_alerts")
    .select("*")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json(
      { error: "Unable to load unusual spending alerts" },
      { status: 500 }
    );
  }

  return NextResponse.json({ alerts: data ?? [] });
}
