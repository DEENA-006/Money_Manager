import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/lib/env";
import { materializeDueRecurringRulesForUser } from "@/lib/recurring/processor";
import { APP_CONFIG } from "@/config/app";

async function handleRecurringCron(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { url, isConfigured } = getSupabasePublicEnv();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!isConfigured || !serviceKey) {
    return NextResponse.json({ error: "Server credentials missing" }, { status: 503 });
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: activeRules, error } = await admin
    .from("recurring_rules")
    .select("user_id")
    .eq("is_paused", false);

  if (error) {
    return NextResponse.json(
      { error: "Unable to query recurring rules" },
      { status: 500 }
    );
  }

  const uniqueUserIds = [
    ...new Set((activeRules ?? []).map((r: { user_id: string }) => r.user_id)),
  ];

  let totalCreated = 0;
  for (const userId of uniqueUserIds) {
    const { data: userSettings } = await admin
      .from("settings")
      .select("timezone")
      .eq("user_id", userId)
      .maybeSingle();

    const { createdCount } = await materializeDueRecurringRulesForUser(
      admin,
      userId,
      userSettings?.timezone ?? APP_CONFIG.defaultTimezone
    );
    totalCreated += createdCount;
  }

  return NextResponse.json({
    processedUsers: uniqueUserIds.length,
    createdEntries: totalCreated,
  });
}

export async function GET(request: Request) {
  return handleRecurringCron(request);
}

export async function POST(request: Request) {
  return handleRecurringCron(request);
}
