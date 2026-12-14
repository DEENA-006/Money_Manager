"use client";

import * as React from "react";
import { APP_CONFIG, type AppLocale } from "@/config/app";
import {
  createClientTranslator,
  getClientLocaleRevision,
  hasLoadedClientLocale,
  loadClientLocaleMessages,
  normalizeLocale,
  registerClientMessages,
  subscribeClientLocaleDict,
  type Messages,
} from "@/lib/i18n/client";

interface I18nContextValue {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const I18nContext = React.createContext<I18nContextValue | null>(null);

const LOCALE_STORAGE_KEY = "mm_locale";
const LOCALE_EVENT = "mm-locale-change";

function syncLocaleCookie(locale: AppLocale) {
  if (typeof document === "undefined") return;
  document.cookie = `${LOCALE_STORAGE_KEY}=${locale}; path=/; max-age=31536000; SameSite=Lax`;
}

if (typeof window !== "undefined") {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    const normalized = stored ? normalizeLocale(stored) : APP_CONFIG.defaultLanguage;
    if (normalized !== "en" && !hasLoadedClientLocale(normalized)) {
      void loadClientLocaleMessages(normalized).catch(() => {});
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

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
  initialMessages,
}: {
  children: React.ReactNode;
  initialLocale?: AppLocale;
  initialMessages?: Messages;
}) {
  const normalizedInitial = normalizeLocale(initialLocale);

  React.useState(() => {
    if (
      initialMessages &&
      normalizedInitial !== "en" &&
      !hasLoadedClientLocale(normalizedInitial)
    ) {
      registerClientMessages(normalizedInitial, initialMessages);
    }
    return null;
  });

  const locale = React.useSyncExternalStore(
    subscribeLocale,
    () => {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      return stored ? normalizeLocale(stored) : normalizedInitial;
    },
    () => normalizedInitial
  );

  const dictRevision = React.useSyncExternalStore(
    subscribeClientLocaleDict,
    getClientLocaleRevision,
    () => 0
  );

  React.useEffect(() => {
    document.documentElement.lang = locale;
    syncLocaleCookie(locale);
    if (locale !== "en" && !hasLoadedClientLocale(locale)) {
      void loadClientLocaleMessages(locale).catch(() => {
        document.documentElement.removeAttribute("data-locale-pending");
      });
    }
  }, [locale]);

  React.useEffect(() => {
    if (locale === "en" || hasLoadedClientLocale(locale)) {
      document.documentElement.removeAttribute("data-locale-pending");
    }
  }, [locale, dictRevision]);

  const setLocale = React.useCallback((next: AppLocale) => {
    const normalized = normalizeLocale(next);
    if (normalized === "en" || hasLoadedClientLocale(normalized)) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
      syncLocaleCookie(normalized);
      window.dispatchEvent(new Event(LOCALE_EVENT));
      return;
    }
    void loadClientLocaleMessages(normalized)
      .then(() => {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
        syncLocaleCookie(normalized);
        window.dispatchEvent(new Event(LOCALE_EVENT));
      })
      .catch(() => {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
        syncLocaleCookie(normalized);
        window.dispatchEvent(new Event(LOCALE_EVENT));
      });
  }, []);

  const t = React.useMemo(() => {
    void dictRevision;
    return createClientTranslator(locale);
  }, [locale, dictRevision]);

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
