import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { recurringRuleCreateSchema } from "@/lib/validation/phase1";
import { getNextOccurrenceDate } from "@/lib/recurring/schedule";
import { materializeDueRecurringRulesForUser } from "@/lib/recurring/processor";
import { APP_CONFIG } from "@/config/app";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data, error } = await supabase
    .from("recurring_rules")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: "Unable to load recurring rules" },
      { status: 500 }
    );
  }

  return NextResponse.json({ rules: data ?? [] });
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

  const parsed = recurringRuleCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid recurring rule",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const { data: userSettings } = await supabase
    .from("settings")
    .select("currency, timezone")
    .eq("user_id", user.id)
    .maybeSingle();

  const startDay = Number(input.start_date.split("-")[2]);
  const dayOfMonth =
    input.frequency === "monthly" ? (input.day_of_month ?? startDay) : null;

  const nextRunDate = input.is_paused
    ? null
    : getNextOccurrenceDate(
        {
          frequency: input.frequency,
          day_of_month: dayOfMonth,
          start_date: input.start_date,
        },
        null
      );

  const { data: rule, error } = await supabase
    .from("recurring_rules")
    .insert({
      user_id: user.id,
      household_id: input.household_id ?? null,
      type: input.type,
      amount: input.amount,
      currency: userSettings?.currency ?? APP_CONFIG.defaultCurrency,
      category_id: input.category_id ?? null,
      item: input.item ?? null,
      note: input.note ?? null,
      need_want: input.type === "expense" ? (input.need_want ?? null) : null,
      is_private: input.is_private,
      frequency: input.frequency,
      day_of_month: dayOfMonth,
      start_date: input.start_date,
      end_date: input.end_date ?? null,
      next_run_date: nextRunDate,
      is_paused: input.is_paused,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Unable to create recurring rule" },
      { status: 500 }
    );
  }

  const timezone = userSettings?.timezone ?? APP_CONFIG.defaultTimezone;
  await materializeDueRecurringRulesForUser(supabase, user.id, timezone);

  const { data: refreshed } = await supabase
    .from("recurring_rules")
    .select("*")
    .eq("id", rule.id)
    .single();

  return NextResponse.json({ rule: refreshed ?? rule }, { status: 201 });
}
