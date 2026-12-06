import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  getTelegramWebhookSecret,
  isTelegramRemindersEnabled,
  sendTelegramMessage,
} from "@/lib/telegram/bot";
import { telegramWebhookUpdateSchema } from "@/lib/validation/phase2";

function verifyTelegramSecret(request: Request): boolean {
  const expected = getTelegramWebhookSecret();
  const provided = request.headers.get("x-telegram-bot-api-secret-token");
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!isTelegramRemindersEnabled()) {
    return NextResponse.json({ error: "Disabled" }, { status: 404 });
  }

  if (!verifyTelegramSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const parsed = telegramWebhookUpdateSchema.safeParse(body);
  if (!parsed.success || !parsed.data.message) {
    return NextResponse.json({ ok: true });
  }

  const chatId = String(parsed.data.message.chat.id);
  const rawText = parsed.data.message.text?.trim() ?? "";
  const candidateCode = rawText
    .replace(/^\/start(?:@\w+)?\s+/i, "")
    .trim()
    .toUpperCase();

  if (!/^[A-Z0-9]{6,16}$/.test(candidateCode)) {
    await sendTelegramMessage(
      chatId,
      "Please send your Money Manager link code from Settings to connect reminders."
    );
    return NextResponse.json({ ok: true });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Not configured" }, { status: 500 });
  }

  const nowIso = new Date().toISOString();
  const { data: linkRow } = await admin
    .from("telegram_link_codes")
    .select("id, user_id, expires_at, used_at")
    .eq("code", candidateCode)
    .is("used_at", null)
    .gt("expires_at", nowIso)
    .maybeSingle();

  if (!linkRow) {
    await sendTelegramMessage(
      chatId,
      "This code is invalid or expired. Generate a fresh code inside Money Manager Settings."
    );
    return NextResponse.json({ ok: true });
  }

  await admin
    .from("telegram_link_codes")
    .update({ used_at: nowIso })
    .eq("id", linkRow.id)
    .is("used_at", null);

  await admin.from("settings").upsert(
    {
      user_id: linkRow.user_id,
      telegram_chat_id: chatId,
      telegram_enabled: true,
    },
    { onConflict: "user_id" }
  );

  await sendTelegramMessage(
    chatId,
    "Connected! Your daily reminders and weekly summaries can now arrive here too."
  );

  return NextResponse.json({ ok: true, linked: true });
}
