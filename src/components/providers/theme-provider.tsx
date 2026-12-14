"use client";

import * as React from "react";
import {
  applyPaletteToLocalStorage,
  PALETTE_STORAGE_KEY,
  syncPaletteFromServer,
  THEME_CHANGE_EVENT,
} from "@/lib/offline/palette-sync";
import {
  ANIMATION_CHANGE_EVENT,
  ANIMATION_STORAGE_KEY,
  syncMotionAttributeOnDocument,
} from "@/lib/motion/tokens";

export type ThemePalette = "green" | "gold";
export type ThemePreference = "light" | "dark" | "system";
export type TextSizePreference = "normal" | "large" | "xl";

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: "light" | "dark";
  palette: ThemePalette;
  textSize: TextSizePreference;
  setTheme: (next: ThemePreference) => void;
  setPalette: (
    next: ThemePalette,
    options?: { markPending?: boolean; clearPending?: boolean }
  ) => void;
  syncServerPalette: (serverPalette?: string | null) => void;
  setTextSize: (next: TextSizePreference) => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

const THEME_STORAGE_KEY = "mm_theme";
const TEXT_SIZE_STORAGE_KEY = "mm_text_size";

function subscribeStorage(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(THEME_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(THEME_CHANGE_EVENT, callback);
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
    const wantsDark = resolvedTheme === "dark";
    if (root.classList.contains("dark") !== wantsDark) {
      root.classList.toggle("dark", wantsDark);
    }
    if (root.style.colorScheme !== resolvedTheme) {
      root.style.colorScheme = resolvedTheme;
    }
    if (root.getAttribute("data-palette") !== palette) {
      root.setAttribute("data-palette", palette);
    }
    if (root.getAttribute("data-text-size") !== textSize) {
      root.setAttribute("data-text-size", textSize);
    }
  }, [resolvedTheme, palette, textSize]);

  React.useEffect(() => {
    syncMotionAttributeOnDocument();
    const onMotionUpdate = () => syncMotionAttributeOnDocument();
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === ANIMATION_STORAGE_KEY) {
        syncMotionAttributeOnDocument();
      }
    };
    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    window.addEventListener(ANIMATION_CHANGE_EVENT, onMotionUpdate);
    window.addEventListener("storage", onStorage);
    mq?.addEventListener("change", onMotionUpdate);
    return () => {
      window.removeEventListener(ANIMATION_CHANGE_EVENT, onMotionUpdate);
      window.removeEventListener("storage", onStorage);
      mq?.removeEventListener("change", onMotionUpdate);
    };
  }, []);

  const setTheme = React.useCallback((next: ThemePreference) => {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  }, []);

  const setPalette = React.useCallback(
    (
      next: ThemePalette,
      options?: { markPending?: boolean; clearPending?: boolean }
    ) => {
      applyPaletteToLocalStorage(next, options);
    },
    []
  );

  const syncServerPalette = React.useCallback((serverPalette?: string | null) => {
    syncPaletteFromServer(serverPalette);
  }, []);

  const setTextSize = React.useCallback((next: TextSizePreference) => {
    window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, next);
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  }, []);

  const value = React.useMemo(
    () => ({
      theme,
      resolvedTheme,
      palette,
      textSize,
      setTheme,
      setPalette,
      syncServerPalette,
      setTextSize,
    }),
    [
      theme,
      resolvedTheme,
      palette,
      textSize,
      setTheme,
      setPalette,
      syncServerPalette,
      setTextSize,
    ]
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
