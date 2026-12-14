import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  buildWorkspaceBackupJson,
  generateWorkspaceBackupExcelBuffer,
} from "@/lib/backup/backup";
import type { BudgetRecord, SavingsGoalRecord } from "@/lib/decisions/types";
import type { LocalCategory, LocalShortcut, LocalTransaction } from "@/lib/offline/db";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";

export async function GET(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "backup_export", 20, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const formatParam = new URL(request.url).searchParams.get("format");
  const format = formatParam === "xlsx" ? "xlsx" : "json";

  const [settingsRes, catsRes, txRes, scRes, budgetsRes, goalsRes] = await Promise.all([
    supabase
      .from("settings")
      .select("currency, language")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("categories")
      .select("*")
      .eq("user_id", user.id)
      .order("sort_order", { ascending: true }),
    supabase
      .from("transactions")
      .select("*")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .order("tx_date", { ascending: false }),
    supabase
      .from("shortcuts")
      .select("*")
      .eq("user_id", user.id)
      .is("deleted_at", null),
    supabase.from("budgets").select("*").eq("user_id", user.id).eq("period", "monthly"),
    supabase
      .from("savings_goals")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_archived", false),
  ]);

  const currency = settingsRes.data?.currency ?? APP_CONFIG.defaultCurrency;
  const locale = (settingsRes.data?.language ?? APP_CONFIG.defaultLanguage) as
    "en" | "ta" | "hi";

  const categories = (catsRes.data ?? []) as LocalCategory[];
  const backup = buildWorkspaceBackupJson({
    currency,
    categories,
    transactions: (txRes.data ?? []) as LocalTransaction[],
    shortcuts: (scRes.data ?? []) as LocalShortcut[],
    budgets: (budgetsRes.data ?? []) as BudgetRecord[],
    goals: (goalsRes.data ?? []) as SavingsGoalRecord[],
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === "xlsx") {
    const buffer = await generateWorkspaceBackupExcelBuffer({
      backup,
      categories,
      locale,
    });
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="moneymate-backup-${dateTag}.xlsx"`,
      },
    });
  }

  return new NextResponse(JSON.stringify(backup, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="moneymate-backup-${dateTag}.json"`,
    },
  });
}
