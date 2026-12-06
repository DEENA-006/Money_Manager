import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { dailyLogSchema } from "@/lib/validation/phase1";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("daily_logs")
    .select("*")
    .eq("user_id", user.id)
    .order("log_date", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Unable to load daily logs" }, { status: 500 });
  }

  return NextResponse.json({ dailyLogs: data ?? [] });
}

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = dailyLogSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid daily log date" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("daily_logs")
    .upsert(
      {
        user_id: user.id,
        log_date: parsed.data.log_date,
        status: parsed.data.status,
      },
      { onConflict: "user_id,log_date" }
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Unable to mark day as logged" },
      { status: 500 }
    );
  }

  return NextResponse.json({ dailyLog: data });
}

export async function DELETE(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = dailyLogSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid daily log date" }, { status: 400 });
  }

  const { error } = await supabase
    .from("daily_logs")
    .delete()
    .eq("user_id", user.id)
    .eq("log_date", parsed.data.log_date);

  if (error) {
    return NextResponse.json({ error: "Unable to remove daily log" }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
