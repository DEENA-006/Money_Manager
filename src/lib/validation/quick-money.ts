import { parseDecimalMoneyToMinor } from "@/lib/money/amount";

export const MAX_RECEIPT_FILES = 3;
export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const ALLOWED_RECEIPT_MIME_TYPES = [
  ...ALLOWED_IMAGE_MIME_TYPES,
  "application/pdf",
] as const;

export function validateUploadFileLimits(
  fileName: string,
  fileSize: number,
  mimeType: string,
  allowedMimeTypes: readonly string[],
  maxFileBytes: number = MAX_FILE_BYTES
): { ok: true } | { ok: false; code: "too_large" | "invalid_type" | "empty" } {
  if (!fileName || fileSize <= 0) {
    return { ok: false, code: "empty" };
  }
  if (fileSize > maxFileBytes) {
    return { ok: false, code: "too_large" };
  }
  if (!allowedMimeTypes.includes(mimeType)) {
    return { ok: false, code: "invalid_type" };
  }
  return { ok: true };
}

export function validatePositiveMoneyString(
  value: string
): { ok: true; value: string } | { ok: false; messageKey: string } {
  const trimmed = value.trim();
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, messageKey: "validation.invalidAmount" };
  }
  try {
    if (parseDecimalMoneyToMinor(trimmed, "INR") <= BigInt(0)) {
      return { ok: false, messageKey: "validation.amountMustBePositive" };
    }
    return { ok: true, value: trimmed };
  } catch {
    return { ok: false, messageKey: "validation.amountMustBePositive" };
  }
}

export function isValidPositiveMoneyString(value: string): boolean {
  return validatePositiveMoneyString(value).ok;
}
