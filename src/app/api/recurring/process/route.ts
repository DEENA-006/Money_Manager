import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { materializeDueRecurringRulesForUser } from "@/lib/recurring/processor";
import { APP_CONFIG } from "@/config/app";

export async function POST() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { data: userSettings } = await supabase
    .from("settings")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();

  const result = await materializeDueRecurringRulesForUser(
    supabase,
    user.id,
    userSettings?.timezone ?? APP_CONFIG.defaultTimezone
  );

  return NextResponse.json(result);
}
