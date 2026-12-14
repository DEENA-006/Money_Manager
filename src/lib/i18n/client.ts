import en from "@/messages/en.json";
import type { AppLocale } from "@/config/app";
export { LOCALE_LABELS, normalizeLocale } from "@/lib/i18n/config";

export type Messages = typeof en;

const LOADED_DICTIONARIES: Partial<Record<AppLocale, Messages>> = {
  en,
};
const INFLIGHT_LOADS = new Map<AppLocale, Promise<Messages>>();
const DICT_LISTENERS = new Set<() => void>();
let dictRevision = 0;

function emitDictLoaded() {
  dictRevision += 1;
  for (const listener of DICT_LISTENERS) {
    listener();
  }
}

export function subscribeClientLocaleDict(listener: () => void): () => void {
  DICT_LISTENERS.add(listener);
  return () => DICT_LISTENERS.delete(listener);
}

export function getClientLocaleRevision(): number {
  return dictRevision;
}

export function hasLoadedClientLocale(locale: AppLocale): boolean {
  return Boolean(LOADED_DICTIONARIES[locale]);
}

export function registerClientMessages(locale: AppLocale, dict: Messages): void {
  LOADED_DICTIONARIES[locale] = dict;
}

export function resetClientLocaleCache(locale?: AppLocale): void {
  if (locale && locale !== "en") {
    delete LOADED_DICTIONARIES[locale];
    return;
  }
  delete LOADED_DICTIONARIES.ta;
  delete LOADED_DICTIONARIES.hi;
}

export async function loadClientLocaleMessages(locale: AppLocale): Promise<Messages> {
  const cached = LOADED_DICTIONARIES[locale];
  if (cached) return cached;

  let pending = INFLIGHT_LOADS.get(locale);
  if (!pending) {
    const preloaded =
      typeof window !== "undefined"
        ? (
            window as Window & {
              __mmLocalePreload?: {
                locale?: string;
                promise?: Promise<Messages | null>;
              };
            }
          ).__mmLocalePreload
        : undefined;

    const loadViaDynamicImport = (): Promise<Messages> =>
      (locale === "ta"
        ? import("@/messages/ta.json")
        : import("@/messages/hi.json")
      ).then((mod) => mod.default as Messages);

    const sourcePromise: Promise<Messages> =
      preloaded && preloaded.locale === locale && preloaded.promise
        ? preloaded.promise.then((dict) => dict ?? loadViaDynamicImport())
        : loadViaDynamicImport();

    pending = sourcePromise
      .then((dict) => {
        LOADED_DICTIONARIES[locale] = dict;
        INFLIGHT_LOADS.delete(locale);
        emitDictLoaded();
        return dict;
      })
      .catch((err) => {
        INFLIGHT_LOADS.delete(locale);
        throw err;
      });
    INFLIGHT_LOADS.set(locale, pending);
  }
  return pending;
}

function getNestedValue(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object" && key in acc) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

export function translateClient(
  locale: AppLocale,
  key: string,
  params?: Record<string, string | number>
): string {
  const dict = LOADED_DICTIONARIES[locale] ?? LOADED_DICTIONARIES.en ?? en;
  const raw = getNestedValue(dict, key) ?? getNestedValue(en, key);
  if (typeof raw !== "string") {
    return key;
  }
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, token: string) =>
    token in params ? String(params[token]) : `{${token}}`
  );
}

export function createClientTranslator(locale: AppLocale) {
  return (key: string, params?: Record<string, string | number>) =>
    translateClient(locale, key, params);
}
