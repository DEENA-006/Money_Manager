import type { jsPDF } from "jspdf";

const TAMIL_RE = /[\u0B80-\u0BFF]/;
const HINDI_RE = /[\u0900-\u097F]/;

const fontBase64Cache = new Map<string, Promise<string | null>>();

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function fetchOrReadFontBase64(fileName: string): Promise<string | null> {
  const g = globalThis as {
    __mmReadPdfFont?: (name: string) => Promise<string | null>;
  };
  if (typeof g.__mmReadPdfFont === "function") {
    const serverLoaded = await g.__mmReadPdfFont(fileName);
    if (serverLoaded) return serverLoaded;
  }

  if (typeof window !== "undefined" && typeof fetch === "function") {
    try {
      const res = await fetch(`/fonts/${encodeURIComponent(fileName)}`, {
        credentials: "same-origin",
      });
      if (!res.ok) return null;
      const ab = await res.arrayBuffer();
      return uint8ToBase64(new Uint8Array(ab));
    } catch {
      return null;
    }
  }

  return null;
}

export function loadPdfFontBase64(fileName: string): Promise<string | null> {
  const cached = fontBase64Cache.get(fileName);
  if (cached) return cached;
  const promise = fetchOrReadFontBase64(fileName).then((val) => {
    if (!val) fontBase64Cache.delete(fileName);
    return val;
  });
  fontBase64Cache.set(fileName, promise);
  return promise;
}

export type PdfFontFamily =
  "NotoSans" | "NotoSansTamil" | "NotoSansDevanagari" | "helvetica";

export interface PdfFontController {
  unicodeReady: boolean;
  baseFont: PdfFontFamily;
  pickFont: (text: string) => PdfFontFamily;
  drawText: (
    doc: jsPDF,
    text: string,
    x: number,
    y: number,
    style?: "normal" | "bold"
  ) => void;
}

/**
 * Embeds bundled SIL OFL Noto Sans fonts supporting ₹ (INR), USD, GBP, EUR,
 * and dynamically attaches Tamil or Hindi Noto fonts only when the document contains those scripts.
 */
export async function configurePdfUnicodeFonts(
  doc: jsPDF,
  sampleTexts: string[]
): Promise<PdfFontController> {
  const combined = sampleTexts.join("\n");
  const needsTamil = TAMIL_RE.test(combined);
  const needsHindi = HINDI_RE.test(combined);

  const [regularB64, boldB64, tamilB64, hindiB64] = await Promise.all([
    loadPdfFontBase64("NotoSans-Regular.ttf"),
    loadPdfFontBase64("NotoSans-Bold.ttf"),
    needsTamil ? loadPdfFontBase64("NotoSansTamil-Regular.ttf") : Promise.resolve(null),
    needsHindi
      ? loadPdfFontBase64("NotoSansDevanagari-Regular.ttf")
      : Promise.resolve(null),
  ]);

  if (!regularB64) {
    return {
      unicodeReady: false,
      baseFont: "helvetica",
      pickFont: () => "helvetica",
      drawText: (targetDoc, text, x, y, style = "normal") => {
        targetDoc.setFont("helvetica", style);
        targetDoc.text(text, x, y);
      },
    };
  }

  doc.addFileToVFS("NotoSans-Regular.ttf", regularB64);
  doc.addFont("NotoSans-Regular.ttf", "NotoSans", "normal");
  if (boldB64) {
    doc.addFileToVFS("NotoSans-Bold.ttf", boldB64);
    doc.addFont("NotoSans-Bold.ttf", "NotoSans", "bold");
  } else {
    doc.addFont("NotoSans-Regular.ttf", "NotoSans", "bold");
  }

  const hasTamilFont = Boolean(tamilB64);
  if (tamilB64) {
    doc.addFileToVFS("NotoSansTamil-Regular.ttf", tamilB64);
    doc.addFont("NotoSansTamil-Regular.ttf", "NotoSansTamil", "normal");
    doc.addFont("NotoSansTamil-Regular.ttf", "NotoSansTamil", "bold");
  }

  const hasHindiFont = Boolean(hindiB64);
  if (hindiB64) {
    doc.addFileToVFS("NotoSansDevanagari-Regular.ttf", hindiB64);
    doc.addFont("NotoSansDevanagari-Regular.ttf", "NotoSansDevanagari", "normal");
    doc.addFont("NotoSansDevanagari-Regular.ttf", "NotoSansDevanagari", "bold");
  }

  doc.setFont("NotoSans", "normal");

  const pickFont = (text: string): PdfFontFamily => {
    if (hasTamilFont && TAMIL_RE.test(text)) return "NotoSansTamil";
    if (hasHindiFont && HINDI_RE.test(text)) return "NotoSansDevanagari";
    return "NotoSans";
  };

  return {
    unicodeReady: true,
    baseFont: "NotoSans",
    pickFont,
    drawText: (targetDoc, text, x, y, style = "normal") => {
      targetDoc.setFont(pickFont(text), style);
      targetDoc.text(text, x, y);
    },
  };
}
