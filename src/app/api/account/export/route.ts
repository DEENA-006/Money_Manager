import { NextResponse } from "next/server";
import {
  collectFullAccountExportForUser,
  generateFullAccountExportExcelBuffer,
} from "@/lib/account/deletion";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";

export async function GET(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const allowed = await checkSensitiveRateLimit(supabase, "account_export", 10, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const formatParam = new URL(request.url).searchParams.get("format");
  const format = formatParam === "xlsx" ? "xlsx" : "json";

  const { payload, rawCategories, locale } = await collectFullAccountExportForUser(
    supabase,
    user.id,
    user.email ?? null
  );

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === "xlsx") {
    const buffer = await generateFullAccountExportExcelBuffer({
      exportData: payload,
      categories: rawCategories,
      locale,
    });
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="moneymate-account-export-${dateTag}.xlsx"`,
      },
    });
  }

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="moneymate-account-export-${dateTag}.json"`,
    },
  });
}
