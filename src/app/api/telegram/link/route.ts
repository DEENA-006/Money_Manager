import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import {
  generateOneTimeTelegramCode,
  getTelegramBotUsername,
  isTelegramConfigured,
  isTelegramRemindersEnabled,
} from "@/lib/telegram/bot";

export async function GET() {
  const { errorResponse } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  return NextResponse.json({
    enabled: isTelegramRemindersEnabled(),
    configured: isTelegramConfigured(),
    botUsername: getTelegramBotUsername(),
  });
}

export async function POST() {
  if (!isTelegramRemindersEnabled()) {
    return NextResponse.json(
      { error: "Telegram reminders are not enabled" },
      { status: 404 }
    );
  }

  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const code = generateOneTimeTelegramCode();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  const { error } = await supabase.from("telegram_link_codes").insert({
    user_id: user.id,
    code,
    expires_at: expiresAt,
  });

  if (error) {
    return NextResponse.json(
      { error: "Unable to create Telegram link code" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    code,
    expiresAt,
    botUsername: getTelegramBotUsername(),
  });
}

export async function DELETE() {
  if (!isTelegramRemindersEnabled()) {
    return NextResponse.json(
      { error: "Telegram reminders are not enabled" },
      { status: 404 }
    );
  }

  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { error } = await supabase
    .from("settings")
    .update({
      telegram_chat_id: null,
      telegram_enabled: false,
    })
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: "Unable to unlink Telegram" }, { status: 500 });
  }

  return NextResponse.json({ unlinked: true });
}
