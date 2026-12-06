/**
 * Exact integer minor-unit and decimal-string money utilities.
 * Money is NEVER represented or computed with IEEE-754 floating point arithmetic.
 */

const DECIMAL_MONEY_RE = /^(-)?(\d+)(?:\.(\d+))?$/;

export function getCurrencyMinorExponent(currencyCode: string): number {
  const code = currencyCode.trim().toUpperCase();
  if (code === "JPY" || code === "KRW" || code === "VND") return 0;
  if (code === "BHD" || code === "KWD" || code === "OMR") return 3;
  return 2;
}

/**
 * Parses a decimal money string (e.g. "1250.50") or integer minor units into bigint minor units.
 */
export function parseDecimalMoneyToMinor(
  input: string | bigint,
  currencyCode = "INR"
): bigint {
  if (typeof input === "bigint") {
    return input;
  }

  const trimmed = input.trim().replace(/,/g, "");
  const match = DECIMAL_MONEY_RE.exec(trimmed);
  if (!match) {
    throw new Error("Invalid money format");
  }

  const exponent = getCurrencyMinorExponent(currencyCode);
  const negative = match[1] === "-";
  const wholePart = match[2];
  const fracPart = match[3] ?? "";

  if (fracPart.length > exponent) {
    throw new Error("Too many decimal places for currency");
  }

  const paddedFrac = fracPart.padEnd(exponent, "0");
  const combined = BigInt(`${wholePart}${paddedFrac}`);
  return negative ? -combined : combined;
}

/**
 * Converts integer minor units (e.g. paise) to an exact decimal string (e.g. "1250.50")
 * suitable for Postgres numeric(14,2) storage or Intl.NumberFormat(decimalString).
 */
export function minorToDecimalString(minorUnits: bigint, currencyCode = "INR"): string {
  const exponent = getCurrencyMinorExponent(currencyCode);
  const negative = minorUnits < BigInt(0);
  const abs = negative ? -minorUnits : minorUnits;
  const raw = abs.toString();

  if (exponent === 0) {
    return negative && abs > BigInt(0) ? `-${raw}` : raw;
  }

  const padded = raw.padStart(exponent + 1, "0");
  const splitIdx = padded.length - exponent;
  const whole = padded.slice(0, splitIdx);
  const frac = padded.slice(splitIdx);
  const prefix = negative && abs > BigInt(0) ? "-" : "";
  return `${prefix}${whole}.${frac}`;
}

export function addMinor(a: bigint, b: bigint): bigint {
  return a + b;
}

export function subtractMinor(a: bigint, b: bigint): bigint {
  return a - b;
}

export function isPositiveMinor(amount: bigint): boolean {
  return amount > BigInt(0);
}
