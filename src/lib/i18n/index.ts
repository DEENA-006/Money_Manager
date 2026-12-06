import en from "@/messages/en.json";
import ta from "@/messages/ta.json";
import hi from "@/messages/hi.json";
import { APP_CONFIG, SUPPORTED_LOCALES, type AppLocale } from "@/config/app";

export type Messages = typeof en;

const DICTIONARIES: Record<AppLocale, Messages> = {
  en,
  ta,
  hi,
};

export const LOCALE_LABELS: Record<
  AppLocale,
  { nativeName: string; englishName: string; bcp47: string }
> = {
  en: { nativeName: "English", englishName: "English", bcp47: "en-US" },
  ta: { nativeName: "தமிழ்", englishName: "Tamil", bcp47: "ta-IN" },
  hi: { nativeName: "हिन्दी", englishName: "Hindi", bcp47: "hi-IN" },
};

export function normalizeLocale(value?: string | null): AppLocale {
  if (value && (SUPPORTED_LOCALES as readonly string[]).includes(value)) {
    return value as AppLocale;
  }
  return APP_CONFIG.defaultLanguage;
}

export function getMessages(locale?: string | null): Messages {
  return DICTIONARIES[normalizeLocale(locale)];
}

function getNestedValue(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object" && key in acc) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

export function translate(
  locale: AppLocale,
  key: string,
  params?: Record<string, string | number>
): string {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES.en;
  const raw = getNestedValue(dict, key) ?? getNestedValue(DICTIONARIES.en, key);
  if (typeof raw !== "string") {
    return key;
  }
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, token: string) =>
    token in params ? String(params[token]) : `{${token}}`
  );
}

export function createTranslator(locale: AppLocale) {
  return (key: string, params?: Record<string, string | number>) =>
    translate(locale, key, params);
}
