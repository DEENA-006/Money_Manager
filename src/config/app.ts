export const APP_CONFIG = {
  /** Working application name — change in one place to rename the product */
  name: "Money Manager",
  shortName: "MoneyMgr",
  taglineKey: "app.tagline",
  defaultCurrency: "INR",
  defaultTimezone: "Asia/Kolkata",
  defaultLanguage: "en",
  defaultPalette: "green",
  defaultTheme: "light",
  defaultReminderTime: "18:00",
  defaultWeeklySummaryDay: "sunday",
  defaultWeeklySummaryTime: "19:00",
  privacyPolicyVersion: "2026-12-01",
  themeColorLight: "#EEF4EF",
  themeColorDark: "#0D1511",
  greenAccentColor: "#1F6B3A",
  goldAccentColor: "#D4AF37",
} as const;

export type AppLocale = "en" | "ta" | "hi";
export const SUPPORTED_LOCALES: readonly AppLocale[] = ["en", "ta", "hi"] as const;
