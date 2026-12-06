import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { recurringRulePatchSchema, uuidSchema } from "@/lib/validation/phase1";
import { getNextOccurrenceDate } from "@/lib/recurring/schedule";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid rule id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = recurringRulePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid recurring rule update" },
      { status: 400 }
    );
  }

  const { data: existing } = await supabase
    .from("recurring_rules")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Rule not found" }, { status: 404 });
  }

  const mergedFrequency = parsed.data.frequency ?? existing.frequency;
  const mergedStartDate = parsed.data.start_date ?? existing.start_date;
  const mergedEndDate =
    parsed.data.end_date !== undefined ? parsed.data.end_date : existing.end_date;

  if (mergedEndDate && mergedEndDate < mergedStartDate) {
    return NextResponse.json(
      { error: "End date must be on or after start date" },
      { status: 400 }
    );
  }

  const mergedDay =
    mergedFrequency === "monthly"
      ? (parsed.data.day_of_month ??
        existing.day_of_month ??
        Number(mergedStartDate.split("-")[2]))
      : null;

  const mergedPaused = parsed.data.is_paused ?? existing.is_paused;
  const nextRun = mergedPaused
    ? null
    : getNextOccurrenceDate(
        {
          frequency: mergedFrequency,
          day_of_month: mergedDay,
          start_date: mergedStartDate,
        },
        existing.last_generated_date
      );

  const { data, error } = await supabase
    .from("recurring_rules")
    .update({
      ...parsed.data,
      day_of_month: mergedDay,
      next_run_date:
        mergedEndDate && nextRun && nextRun > mergedEndDate ? null : nextRun,
      need_want:
        (parsed.data.type ?? existing.type) === "income"
          ? null
          : parsed.data.need_want !== undefined
            ? parsed.data.need_want
            : existing.need_want,
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Unable to update recurring rule" },
      { status: 500 }
    );
  }

  return NextResponse.json({ rule: data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid rule id" }, { status: 400 });
  }

  const { error } = await supabase
    .from("recurring_rules")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json(
      { error: "Unable to delete recurring rule" },
      { status: 500 }
    );
  }

  return NextResponse.json({ deleted: true });
}
