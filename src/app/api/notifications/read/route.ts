import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { notificationsReadSchema } from "@/lib/validation/phase2";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = notificationsReadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid mark-read request" }, { status: 400 });
  }

  const readAt = new Date().toISOString();

  if (parsed.data.all) {
    const { error } = await supabase
      .from("notifications")
      .update({ read_at: readAt })
      .eq("user_id", user.id)
      .is("read_at", null);

    if (error) {
      return NextResponse.json(
        { error: "Unable to mark notifications as read" },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, read_at: readAt });
  }

  const { error } = await supabase
    .from("notifications")
    .update({ read_at: readAt })
    .eq("id", parsed.data.id)
    .eq("user_id", user.id)
    .is("read_at", null);

  if (error) {
    return NextResponse.json(
      { error: "Unable to mark notification as read" },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, read_at: readAt, id: parsed.data.id });
}
