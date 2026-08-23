import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { PdfFontBytes } from "./resumePdfEngine";

/** Server-side default locations of the shipped Calibri TTF assets. */
const NODE_FONT_PATHS: Record<keyof PdfFontBytes, string> = {
  regular: "fonts/calibri-regular.ttf",
  bold: "fonts/calibri-bold.ttf",
  italic: "fonts/calibri-italic.ttf",
};

/**
 * Loads the shipped Calibri TrueType assets from disk for Node-side PDF
 * generation. `publicDir` defaults to `<cwd>/public`; override when running
 * from a different working directory or serving fonts elsewhere.
 */
export async function loadNodePdfFonts(publicDir: string = join(process.cwd(), "public")): Promise<PdfFontBytes> {
  const entries = await Promise.all(
    (Object.entries(NODE_FONT_PATHS) as Array<[keyof PdfFontBytes, string]>).map(async ([style, relativePath]) => {
      const bytes = await readFile(join(publicDir, relativePath));
      return [style, new Uint8Array(bytes)] as const;
    }),
  );
  return Object.fromEntries(entries) as PdfFontBytes;
}
