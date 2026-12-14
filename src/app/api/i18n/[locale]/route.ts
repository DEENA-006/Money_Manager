import { NextResponse } from "next/server";
import { SUPPORTED_LOCALES, type AppLocale } from "@/config/app";
import { getMessages } from "@/lib/i18n";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> }
) {
  const { locale } = await params;
  if (!(SUPPORTED_LOCALES as readonly string[]).includes(locale)) {
    return NextResponse.json({ error: "Unsupported locale" }, { status: 404 });
  }
  const messages = getMessages(locale as AppLocale);
  return NextResponse.json(messages, {
    headers: {
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
