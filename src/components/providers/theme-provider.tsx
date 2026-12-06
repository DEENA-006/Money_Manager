"use client";

import * as React from "react";

export type ThemePalette = "green" | "gold";
export type ThemePreference = "light" | "dark" | "system";
export type TextSizePreference = "normal" | "large" | "xl";

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: "light" | "dark";
  palette: ThemePalette;
  textSize: TextSizePreference;
  setTheme: (next: ThemePreference) => void;
  setPalette: (next: ThemePalette) => void;
  setTextSize: (next: TextSizePreference) => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

const THEME_STORAGE_KEY = "mm_theme";
const PALETTE_STORAGE_KEY = "mm_palette";
const TEXT_SIZE_STORAGE_KEY = "mm_text_size";
const STORAGE_EVENT = "mm-theme-change";

function subscribeStorage(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(STORAGE_EVENT, callback);
  };
}

function subscribeSystemTheme(callback: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getSystemThemeSnapshot(): "light" | "dark" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function getServerSystemTheme(): "light" | "dark" {
  return "light";
}

export function ThemeProvider({
  children,
  initialTheme = "light",
  initialPalette = "green",
  initialTextSize = "normal",
}: {
  children: React.ReactNode;
  initialTheme?: ThemePreference;
  initialPalette?: ThemePalette;
  initialTextSize?: TextSizePreference;
}) {
  const theme = React.useSyncExternalStore(
    subscribeStorage,
    () => {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      return stored && ["light", "dark", "system"].includes(stored)
        ? (stored as ThemePreference)
        : initialTheme;
    },
    () => initialTheme
  );

  const palette = React.useSyncExternalStore(
    subscribeStorage,
    () => {
      const stored = window.localStorage.getItem(PALETTE_STORAGE_KEY);
      return stored && ["green", "gold"].includes(stored)
        ? (stored as ThemePalette)
        : initialPalette;
    },
    () => initialPalette
  );

  const textSize = React.useSyncExternalStore(
    subscribeStorage,
    () => {
      const stored = window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY);
      return stored && ["normal", "large", "xl"].includes(stored)
        ? (stored as TextSizePreference)
        : initialTextSize;
    },
    () => initialTextSize
  );

  const systemTheme = React.useSyncExternalStore(
    subscribeSystemTheme,
    getSystemThemeSnapshot,
    getServerSystemTheme
  );

  const resolvedTheme: "light" | "dark" = theme === "system" ? systemTheme : theme;

  React.useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", resolvedTheme === "dark");
    root.style.colorScheme = resolvedTheme;
    root.setAttribute("data-palette", palette);
    root.setAttribute("data-text-size", textSize);
  }, [resolvedTheme, palette, textSize]);

  const setTheme = React.useCallback((next: ThemePreference) => {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
    window.dispatchEvent(new Event(STORAGE_EVENT));
  }, []);

  const setPalette = React.useCallback((next: ThemePalette) => {
    window.localStorage.setItem(PALETTE_STORAGE_KEY, next);
    window.dispatchEvent(new Event(STORAGE_EVENT));
  }, []);

  const setTextSize = React.useCallback((next: TextSizePreference) => {
    window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, next);
    window.dispatchEvent(new Event(STORAGE_EVENT));
  }, []);

  const value = React.useMemo(
    () => ({
      theme,
      resolvedTheme,
      palette,
      textSize,
      setTheme,
      setPalette,
      setTextSize,
    }),
    [theme, resolvedTheme, palette, textSize, setTheme, setPalette, setTextSize]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return ctx;
}
