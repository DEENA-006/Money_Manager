import { APP_CONFIG } from "@/config/app";

export function isValidTimezone(tz: string): boolean {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function detectDeviceTimezone(): string {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected && isValidTimezone(detected)) {
      return detected;
    }
  } catch {
    // Ignore when Intl is unavailable
  }
  return APP_CONFIG.defaultTimezone;
}

export function normalizeTimezone(tz?: string | null): string {
  if (tz && isValidTimezone(tz)) {
    return tz;
  }
  return APP_CONFIG.defaultTimezone;
}

/**
 * Formats a UTC ISO timestamp (or Date) into YYYY-MM-DD in the user's configured timezone.
 */
export function getLocalDateKeyInTimezone(
  utcInput: string | Date,
  timezone: string = APP_CONFIG.defaultTimezone
): string {
  const date = typeof utcInput === "string" ? new Date(utcInput) : utcInput;
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid transaction date");
  }
  const safeTz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Formats a UTC timestamp in the user's configured timezone and locale.
 */
export function formatDateInTimezone(
  utcInput: string | Date,
  timezone: string = APP_CONFIG.defaultTimezone,
  locale = "en-IN",
  options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "short",
    day: "numeric",
  }
): string {
  const date = typeof utcInput === "string" ? new Date(utcInput) : utcInput;
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: normalizeTimezone(timezone),
  }).format(date);
}

/**
 * Converts a user's local calendar date (YYYY-MM-DD) and optional local HH:mm time
 * in their configured IANA timezone into a UTC ISO-8601 string for database storage.
 */
export function localDateTimeToUtcIso(
  dateStr: string,
  timeStr = "12:00",
  timezone: string = APP_CONFIG.defaultTimezone
): string {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) {
    throw new Error("Expected YYYY-MM-DD date and HH:mm time");
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? "0");
  const safeTz = normalizeTimezone(timezone);

  // Start with a UTC guess at the same wall-clock fields, then adjust by timezone offset.
  const guessUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetAtGuess = getTimezoneOffsetMs(new Date(guessUtc), safeTz);
  let candidate = guessUtc - offsetAtGuess;
  // Re-evaluate once in case the first guess crossed a DST transition.
  const offsetAtCandidate = getTimezoneOffsetMs(new Date(candidate), safeTz);
  if (offsetAtCandidate !== offsetAtGuess) {
    candidate = guessUtc - offsetAtCandidate;
  }

  return new Date(candidate).toISOString();
}

function getTimezoneOffsetMs(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
  const hour = values.hour === 24 ? 0 : values.hour;
  const asUtc = Date.UTC(
    values.year,
    values.month - 1,
    values.day,
    hour,
    values.minute,
    values.second
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Colombo",
  "Asia/Singapore",
  "Asia/Dubai",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
] as const;
