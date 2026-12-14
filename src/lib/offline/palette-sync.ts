import type { ThemePalette } from "@/components/providers/theme-provider";
import type { LocalSettings } from "@/lib/offline/db";

export const PALETTE_STORAGE_KEY = "mm_palette";
export const PALETTE_PENDING_KEY = "mm_palette_pending";
export const THEME_CHANGE_EVENT = "mm-theme-change";

export function normalizePalette(value?: string | null): ThemePalette {
  return value === "gold" ? "gold" : "green";
}

export function readStoredPalette(): ThemePalette | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(PALETTE_STORAGE_KEY);
  return raw === "green" || raw === "gold" ? raw : null;
}

export function readPendingPalette(): ThemePalette | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(PALETTE_PENDING_KEY);
  return raw === "green" || raw === "gold" ? raw : null;
}

export function applyPaletteToLocalStorage(
  palette: ThemePalette,
  options?: { markPending?: boolean; clearPending?: boolean }
): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PALETTE_STORAGE_KEY, palette);
  if (options?.markPending) {
    window.localStorage.setItem(PALETTE_PENDING_KEY, palette);
  } else if (options?.clearPending) {
    window.localStorage.removeItem(PALETTE_PENDING_KEY);
  }
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

/**
 * Loads DB palette onto local device storage when no offline override is pending sync.
 */
export function syncPaletteFromServer(serverPalette?: string | null): void {
  if (typeof window === "undefined") return;
  if (serverPalette !== "green" && serverPalette !== "gold") return;
  if (readPendingPalette()) return;

  if (readStoredPalette() !== serverPalette) {
    applyPaletteToLocalStorage(serverPalette, { clearPending: true });
  }
}

/**
 * Updates palette immediately in localStorage & Dexie, and persists via PATCH /api/settings
 * when online. Queues mm_palette_pending in localStorage if offline or if network fails.
 */
export async function savePaletteOfflineFirst({
  userId,
  palette,
  isOnline,
}: {
  userId: string | null | undefined;
  palette: ThemePalette;
  isOnline: boolean;
}): Promise<{ synced: boolean; settings?: LocalSettings }> {
  const clean = normalizePalette(palette);

  if (!userId) {
    applyPaletteToLocalStorage(clean, { clearPending: true });
    return { synced: true };
  }

  applyPaletteToLocalStorage(clean, { markPending: !isOnline });

  try {
    const { getLocalDb } = await import("@/lib/offline/db");
    const db = getLocalDb();
    await db.settings.where("user_id").equals(userId).modify({ palette: clean });
  } catch {
    // Best-effort local settings cache update
  }

  if (!isOnline) {
    return { synced: false };
  }

  try {
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ palette: clean }),
    });
    if (!res.ok) {
      applyPaletteToLocalStorage(clean, { markPending: true });
      return { synced: false };
    }
    const body = (await res.json()) as { settings: LocalSettings };
    const { getLocalDb } = await import("@/lib/offline/db");
    const db = getLocalDb();
    await db.settings.put({ ...body.settings, palette: clean });
    applyPaletteToLocalStorage(clean, { clearPending: true });
    return { synced: true, settings: body.settings };
  } catch {
    applyPaletteToLocalStorage(clean, { markPending: true });
    return { synced: false };
  }
}

/**
 * Flushes any offline palette change to /api/settings once connectivity is restored.
 */
export async function flushPendingPaletteForUser(
  userId: string
): Promise<ThemePalette | null> {
  const pending = readPendingPalette();
  if (!pending) return null;

  try {
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ palette: pending }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { settings: LocalSettings };
    const { getLocalDb } = await import("@/lib/offline/db");
    const db = getLocalDb();
    await db.settings.put({ ...body.settings, palette: pending });
    applyPaletteToLocalStorage(pending, { clearPending: true });
    return pending;
  } catch {
    return null;
  }
}
