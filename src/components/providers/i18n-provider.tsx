"use client";

import * as React from "react";
import { APP_CONFIG, type AppLocale } from "@/config/app";
import { createTranslator, normalizeLocale } from "@/lib/i18n";

interface I18nContextValue {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const I18nContext = React.createContext<I18nContextValue | null>(null);

const LOCALE_STORAGE_KEY = "mm_locale";
const LOCALE_EVENT = "mm-locale-change";

function subscribeLocale(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(LOCALE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(LOCALE_EVENT, callback);
  };
}

export function I18nProvider({
  children,
  initialLocale = APP_CONFIG.defaultLanguage,
}: {
  children: React.ReactNode;
  initialLocale?: AppLocale;
}) {
  const normalizedInitial = normalizeLocale(initialLocale);

  const locale = React.useSyncExternalStore(
    subscribeLocale,
    () => {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      return stored ? normalizeLocale(stored) : normalizedInitial;
    },
    () => normalizedInitial
  );

  React.useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = React.useCallback((next: AppLocale) => {
    const normalized = normalizeLocale(next);
    window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
    window.dispatchEvent(new Event(LOCALE_EVENT));
  }, []);

  const t = React.useMemo(() => createTranslator(locale), [locale]);

  const value = React.useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = React.useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return ctx;
}
