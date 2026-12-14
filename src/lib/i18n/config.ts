import { APP_CONFIG, SUPPORTED_LOCALES, type AppLocale } from "@/config/app";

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
