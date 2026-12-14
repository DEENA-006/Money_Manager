import { NextResponse } from "next/server";
import { fetchOwnerAdminMetrics, isOwnerUser } from "@/lib/admin/owner";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!isOwnerUser(user)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const metrics = await fetchOwnerAdminMetrics();
  if (!metrics) {
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }

  return NextResponse.json({ metrics });
}
