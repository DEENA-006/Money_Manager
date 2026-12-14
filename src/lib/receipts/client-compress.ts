import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_FILE_BYTES,
  validateUploadFileLimits,
} from "@/lib/validation/quick-money";

export type PreparedReceiptResult =
  | { ok: true; file: File }
  | { ok: false; code: "too_large" | "invalid_type" | "empty" };

async function compressRasterImage(file: File): Promise<File> {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const targetMime =
      file.type === "image/png" || file.type === "image/webp"
        ? "image/webp"
        : "image/jpeg";

    for (const quality of [0.82, 0.7, 0.58]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, targetMime, quality)
      );
      if (!blob) continue;
      if (
        blob.size <= MAX_FILE_BYTES &&
        (blob.size < file.size || file.size > MAX_FILE_BYTES)
      ) {
        const ext = targetMime === "image/webp" ? "webp" : "jpg";
        const baseName = file.name.replace(/\.[^.]+$/, "");
        return new File([blob], `${baseName}.${ext}`, {
          type: targetMime,
          lastModified: Date.now(),
        });
      }
    }
  } catch {
    // Fallback cleanly to size check on original file
  }
  return file;
}

export async function prepareReceiptFileForUpload(
  rawFile: File
): Promise<PreparedReceiptResult> {
  if (
    !ALLOWED_RECEIPT_MIME_TYPES.includes(
      rawFile.type as (typeof ALLOWED_RECEIPT_MIME_TYPES)[number]
    )
  ) {
    return { ok: false, code: "invalid_type" };
  }

  let prepared = rawFile;
  if (rawFile.type.startsWith("image/")) {
    prepared = await compressRasterImage(rawFile);
  }

  const check = validateUploadFileLimits(
    prepared.name,
    prepared.size,
    prepared.type,
    ALLOWED_RECEIPT_MIME_TYPES
  );
  if (!check.ok) {
    return { ok: false, code: check.code };
  }

  return { ok: true, file: prepared };
}
