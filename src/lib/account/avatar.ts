import {
  ALLOWED_IMAGE_MIME_TYPES,
  validateUploadFileLimits,
} from "@/lib/validation/quick-money";

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export type PreparedAvatarResult =
  | { ok: true; file: File }
  | { ok: false; code: "too_large" | "invalid_type" | "empty" };

async function compressAvatarRaster(file: File): Promise<File> {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 512;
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

    for (const quality of [0.84, 0.72, 0.58]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, targetMime, quality)
      );
      if (!blob) continue;
      if (
        blob.size <= AVATAR_MAX_BYTES &&
        (blob.size < file.size || file.size > AVATAR_MAX_BYTES)
      ) {
        const ext = targetMime === "image/webp" ? "webp" : "jpg";
        const baseName = file.name.replace(/\.[^.]+$/, "") || "avatar";
        return new File([blob], `${baseName}.${ext}`, {
          type: targetMime,
          lastModified: Date.now(),
        });
      }
    }
  } catch {
    // Fall back safely to size check on the raw file
  }
  return file;
}

/**
 * Validates avatar MIME type (JPG, PNG, WebP), resizes/compresses cleanly client-side,
 * and enforces the 2 MB upload limit.
 */
export async function prepareAvatarFileForUpload(
  rawFile: File
): Promise<PreparedAvatarResult> {
  if (
    !ALLOWED_IMAGE_MIME_TYPES.includes(
      rawFile.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number]
    )
  ) {
    return { ok: false, code: "invalid_type" };
  }

  const prepared = await compressAvatarRaster(rawFile);
  const check = validateUploadFileLimits(
    prepared.name,
    prepared.size,
    prepared.type,
    ALLOWED_IMAGE_MIME_TYPES,
    AVATAR_MAX_BYTES
  );
  if (!check.ok) {
    return { ok: false, code: check.code };
  }
  return { ok: true, file: prepared };
}
