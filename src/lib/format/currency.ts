import type { AppLocale } from "@/config/app";
import { LOCALE_LABELS } from "@/lib/i18n/config";
import {
  getCurrencyMinorExponent,
  minorToDecimalString,
  parseDecimalMoneyToMinor,
} from "@/lib/money/amount";

export type NumberFormatMode = "auto" | "indian" | "standard";
export type MoneyInput = string | bigint;

const MAX_FORMATTER_CACHE = 64;
const currencyFormatterCache = new Map<string, Intl.NumberFormat>();
const integerFormatterCache = new Map<string, Intl.NumberFormat>();

function getCurrencyFormatter(
  intlLocale: string,
  code: string,
  minFrac: number,
  maxFrac: number
): Intl.NumberFormat {
  const key = `${intlLocale}|${code}|${minFrac}|${maxFrac}`;
  const existing = currencyFormatterCache.get(key);
  if (existing) return existing;
  if (currencyFormatterCache.size >= MAX_FORMATTER_CACHE) {
    currencyFormatterCache.clear();
  }
  const formatter = new Intl.NumberFormat(intlLocale, {
    style: "currency",
    currency: code,
    minimumFractionDigits: minFrac,
    maximumFractionDigits: maxFrac,
  });
  currencyFormatterCache.set(key, formatter);
  return formatter;
}

function getIntegerFormatter(intlLocale: string): Intl.NumberFormat {
  const existing = integerFormatterCache.get(intlLocale);
  if (existing) return existing;
  if (integerFormatterCache.size >= MAX_FORMATTER_CACHE) {
    integerFormatterCache.clear();
  }
  const formatter = new Intl.NumberFormat(intlLocale, {
    maximumFractionDigits: 0,
  });
  integerFormatterCache.set(intlLocale, formatter);
  return formatter;
}

export interface FormatCurrencyOptions {
  currency?: string;
  numberFormat?: NumberFormatMode;
  locale?: AppLocale;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  showSign?: boolean;
  isMinorUnits?: boolean;
}

export const SUPPORTED_CURRENCIES = [
  { code: "INR", symbol: "₹", name: "Indian Rupee (INR)" },
  { code: "USD", symbol: "$", name: "US Dollar (USD)" },
  { code: "EUR", symbol: "€", name: "Euro (EUR)" },
  { code: "GBP", symbol: "£", name: "British Pound (GBP)" },
  { code: "AED", symbol: "د.إ", name: "UAE Dirham (AED)" },
  { code: "SGD", symbol: "S$", name: "Singapore Dollar (SGD)" },
  { code: "JPY", symbol: "¥", name: "Japanese Yen (JPY)" },
] as const;

/**
 * Resolves the Intl locale string used for numeric grouping.
 * INR defaults to Indian numbering (1,00,000) unless the user explicitly selects standard grouping.
 */
export function resolveNumberLocale(
  currency: string,
  numberFormat: NumberFormatMode = "auto",
  appLocale: AppLocale = "en"
): string {
  const normalizedCurrency = currency.toUpperCase();
  if (
    numberFormat === "indian" ||
    (numberFormat === "auto" && normalizedCurrency === "INR")
  ) {
    return "en-IN";
  }
  if (numberFormat === "standard") {
    return "en-US";
  }
  return LOCALE_LABELS[appLocale]?.bcp47 ?? "en-US";
}

/**
 * Formats an exact decimal string (numeric(14,2)) or bigint minor units without floating-point conversion.
 */
export function formatCurrency(
  amount: MoneyInput,
  options: FormatCurrencyOptions = {}
): string {
  const {
    currency = "INR",
    numberFormat = "auto",
    locale = "en",
    minimumFractionDigits,
    maximumFractionDigits,
    showSign = false,
    isMinorUnits = false,
  } = options;

  const code = currency.toUpperCase();
  const exponent = getCurrencyMinorExponent(code);
  const minor =
    typeof amount === "bigint"
      ? amount
      : isMinorUnits
        ? BigInt(amount)
        : parseDecimalMoneyToMinor(amount, code);

  const isNegative = minor < BigInt(0);
  const absMinor = isNegative ? -minor : minor;
  const absDecimal = minorToDecimalString(absMinor, code);
  const isWhole = exponent === 0 || absMinor % BigInt(10 ** exponent) === BigInt(0);

  const intlLocale = resolveNumberLocale(code, numberFormat, locale);
  const minFrac = minimumFractionDigits ?? (isWhole ? 0 : exponent);
  const maxFrac = maximumFractionDigits ?? exponent;
  const formatter = getCurrencyFormatter(intlLocale, code, minFrac, maxFrac);

  // Pass exact decimal string to Intl.NumberFormat (supported in ES2020+ / Intl v3) to avoid float precision loss.
  const formatted = formatter.format(absDecimal as unknown as number);
  if (isNegative) return `-${formatted}`;
  if (showSign && minor > BigInt(0)) return `+${formatted}`;
  return formatted;
}

export function formatIntegerCount(
  value: number | bigint,
  options: Pick<FormatCurrencyOptions, "currency" | "numberFormat" | "locale"> = {}
): string {
  const { currency = "INR", numberFormat = "auto", locale = "en" } = options;
  const intlLocale = resolveNumberLocale(currency, numberFormat, locale);
  return getIntegerFormatter(intlLocale).format(value);
}

/**
 * Formats a live decimal typing string (e.g. "100000." or "100000.5") with
 * currency grouping on the integer part while keeping trailing decimal punctuation intact.
 */
export function formatLiveAmountDisplay(
  rawDecimal: string,
  options: Pick<FormatCurrencyOptions, "currency" | "numberFormat" | "locale"> = {}
): string {
  const clean = rawDecimal.replace(/,/g, "").trim();
  if (!clean) return "";

  const [rawInt, rawDec] = clean.split(".");
  const { currency = "INR", numberFormat = "auto", locale = "en" } = options;
  const intlLocale = resolveNumberLocale(currency, numberFormat, locale);

  const formattedInt = rawInt
    ? getIntegerFormatter(intlLocale).format(BigInt(rawInt) as unknown as number)
    : "0";

  if (clean.includes(".")) {
    return `${formattedInt}.${(rawDec ?? "").slice(0, 2)}`;
  }
  return formattedInt;
}

export function getCurrencySymbol(currency = "INR", locale: AppLocale = "en"): string {
  const code = currency.toUpperCase();
  const known = SUPPORTED_CURRENCIES.find((c) => c.code === code);
  if (known) return known.symbol;
  try {
    const parts = new Intl.NumberFormat(LOCALE_LABELS[locale]?.bcp47 ?? "en-US", {
      style: "currency",
      currency: code,
    }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? code;
  } catch {
    return code;
  }
}

export function addWholeUnitsToDecimalString(
  currentRaw: string,
  deltaUnits: number,
  currency = "INR"
): string {
  const clean = currentRaw.replace(/,/g, "").trim();
  const baseMinor = clean ? parseDecimalMoneyToMinor(clean, currency) : BigInt(0);
  const exponent = getCurrencyMinorExponent(currency);
  const deltaMinor = BigInt(deltaUnits) * BigInt(10 ** exponent);
  return minorToDecimalString(baseMinor + deltaMinor, currency).replace(/\.00$/, "");
}
