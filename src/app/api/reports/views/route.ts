import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { savedReportViewCreateSchema } from "@/lib/validation/phase8";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("saved_report_views")
    .select("*")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: "Unable to load saved views" }, { status: 500 });
  }

  return NextResponse.json({ views: data ?? [] });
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

  const parsed = savedReportViewCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid saved view",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("saved_report_views")
    .insert({
      user_id: user.id,
      name: parsed.data.name,
      tab: parsed.data.tab,
      filters: parsed.data.filters,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: "Unable to save view" }, { status: 500 });
  }

  return NextResponse.json({ view: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing view id" }, { status: 400 });
  }

  const { error } = await supabase
    .from("saved_report_views")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: "Unable to delete saved view" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
