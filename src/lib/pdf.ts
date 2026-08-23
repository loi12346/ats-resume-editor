import { generateResumePdf, PdfFontError } from "./resumePdfEngine";
import type { PdfFontBytes } from "./resumePdfEngine";
import type { ResumeData } from "./types";

export {
  analyzePdfLayout,
  buildResumeLayout,
  generateResumePdf,
  PDF_MAX_FONT_SIZE,
  PDF_MIN_FONT_SIZE,
  PDF_PAGE_HEIGHT,
  PDF_PAGE_WIDTH,
  PdfFontError,
} from "./resumePdfEngine";
export type {
  GenerateResumePdfOptions,
  GenerateResumePdfResult,
  PdfDot,
  PdfFontBytes,
  PdfFontInput,
  PdfLayout,
  PdfLine,
  PdfRule,
} from "./resumePdfEngine";

/**
 * Legacy browser entry point kept for the existing editor UI until it is
 * retired. Fetches the Calibri TTF assets from public URLs and feeds them into
 * the headless engine — all rendering logic lives in `./resumePdfEngine`, which
 * never touches `fetch` or browser globals itself. Font bytes are fetched once
 * per page load and cached, matching the legacy behavior. New callers should
 * use {@link generateResumePdf} directly.
 */
export async function buildPdf(data: ResumeData): Promise<Uint8Array<ArrayBuffer>> {
  const result = await generateResumePdf({ data, fonts: loadBrowserPdfFonts });
  return result.pdf;
}

let browserFontCache: Promise<PdfFontBytes> | null = null;

function loadBrowserPdfFonts(): Promise<PdfFontBytes> {
  browserFontCache ??= Promise.all([
    loadBrowserFont("/fonts/calibri-regular.ttf"),
    loadBrowserFont("/fonts/calibri-bold.ttf"),
    loadBrowserFont("/fonts/calibri-italic.ttf"),
  ]).then(([regular, bold, italic]) => ({ regular, bold, italic }));
  return browserFontCache;
}

async function loadBrowserFont(path: string): Promise<Uint8Array> {
  const response = await fetch(path);
  if (!response.ok) throw new PdfFontError(`Missing PDF font: ${path}`);
  return new Uint8Array(await response.arrayBuffer());
}
