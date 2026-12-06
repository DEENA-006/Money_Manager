import { randomBytes } from "node:crypto";

export function isTelegramRemindersEnabled(): boolean {
  return process.env.ENABLE_TELEGRAM_REMINDERS === "true";
}

export function getTelegramBotToken(): string | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  return token.length > 0 ? token : null;
}

export function getTelegramBotUsername(): string | null {
  const raw = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "") ?? "";
  return raw.length > 0 ? raw : null;
}

export function getTelegramWebhookSecret(): string | null {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
  return secret.length > 0 ? secret : null;
}

export function isTelegramConfigured(): boolean {
  return isTelegramRemindersEnabled() && Boolean(getTelegramBotToken());
}

export function generateOneTimeTelegramCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  let code = "";
  for (let i = 0; i < 8; i += 1) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

export async function sendTelegramMessage(
  chatId: string,
  text: string
): Promise<boolean> {
  if (!isTelegramConfigured()) {
    return false;
  }

  const token = getTelegramBotToken();
  if (!token) {
    return false;
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
