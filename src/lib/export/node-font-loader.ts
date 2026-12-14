import fs from "node:fs/promises";
import path from "node:path";

/**
 * Registers the server/test Node filesystem loader for SIL OFL fonts stored under
 * `public/fonts/`, so `src/lib/export/reports.ts` works offline without importing `node:fs`
 * in Next.js client bundles.
 */
export function registerNodePdfFontLoader(): void {
  const g = globalThis as {
    __mmReadPdfFont?: (fileName: string) => Promise<string | null>;
  };
  if (g.__mmReadPdfFont) return;

  g.__mmReadPdfFont = async (fileName: string) => {
    try {
      const safeName = path.basename(fileName);
      const fontPath = path.join(process.cwd(), "public", "fonts", safeName);
      const buf = await fs.readFile(fontPath);
      return buf.toString("base64");
    } catch {
      return null;
    }
  };
}
