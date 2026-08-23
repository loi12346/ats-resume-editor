import { normalizeResumeData } from "./resumeData";
import type { PdfLayoutAnalysis, ResumeData, ResumeItem } from "./types";

/**
 * Headless resume PDF engine.
 *
 * `generateResumePdf` is the backend contract: given validated
 * {@link ResumeData} and an explicit font source, it returns complete PDF bytes
 * plus the fitted layout analysis. It performs no I/O of its own and touches no
 * browser globals — the caller supplies TrueType byte arrays for all three
 * styles, so the same entry point runs in Node, edge runtimes, and tests alike.
 *
 * Font sources: pass raw bytes `{ regular, bold, italic }`, or an async loader
 * `() => bytes | Promise<bytes>` when bytes should be read lazily (e.g. from
 * disk via `node:fs/promises`, an asset pipeline, or storage).
 *
 * @example Read fonts from the shipped public assets in Node
 * ```ts
 * import { readFile } from "node:fs/promises";
 * const { pdf, layout } = await generateResumePdf({
 *   data,
 *   fonts: {
 *     regular: await readFile("public/fonts/calibri-regular.ttf"),
 *     bold: await readFile("public/fonts/calibri-bold.ttf"),
 *     italic: await readFile("public/fonts/calibri-italic.ttf"),
 *   },
 * });
 * ```
 *
 * Input data is normalized defensively with `normalizeResumeData`, so passing
 * already-normalized data costs nothing and un-normalized data cannot corrupt
 * output.
 *
 * Font problems — a missing style, non-byte values, non-TrueType bytes, or
 * structurally broken font tables — reject with {@link PdfFontError} before a
 * single output byte is produced; the engine never emits a partially rendered
 * file.
 *
 * The result's `pdf` is a self-contained PDF 1.4 byte stream with all three
 * fonts embedded (`/FontFile2`) and Unicode-extractable text (`/ToUnicode`),
 * and `layout` is the fitted {@link PdfLayout} including its `analysis`.
 */
export type PdfLine = {
  text: string;
  font: "regular" | "bold" | "italic";
  size: number;
  x: number;
  y: number;
  page: number;
  align?: "start" | "end";
};

export type PdfRule = {
  x1: number;
  x2: number;
  y: number;
  page: number;
};

export type PdfDot = {
  x: number;
  y: number;
  radius: number;
  page: number;
};

export type PdfLayout = {
  lines: PdfLine[];
  rules: PdfRule[];
  dots: PdfDot[];
  y: number;
  page: number;
  fontSize: number;
  analysis: PdfLayoutAnalysis;
};

/** Raw TrueType font bytes, one per style. */
export type PdfFontBytes = {
  regular: Uint8Array;
  bold: Uint8Array;
  italic: Uint8Array;
};

/** Lazily supplies {@link PdfFontBytes}. */
export type PdfFontLoader = () => PdfFontBytes | Promise<PdfFontBytes>;

/** Explicit font source accepted by {@link generateResumePdf}. */
export type PdfFontInput = PdfFontBytes | PdfFontLoader;

export type GenerateResumePdfOptions = {
  data: ResumeData;
  fonts: PdfFontInput;
};

export type GenerateResumePdfResult = {
  /** Complete PDF 1.4 bytes, safe to write to disk or wrap in a Blob. */
  pdf: Uint8Array<ArrayBuffer>;
  layout: PdfLayout;
};

/** Raised when a font source is missing or unusable; always precedes output. */
export class PdfFontError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PdfFontError";
  }
}

export const PDF_PAGE_WIDTH = 595.28;
export const PDF_PAGE_HEIGHT = 841.89;
export const PDF_MIN_FONT_SIZE = 8;
export const PDF_MAX_FONT_SIZE = 10.2;
const pageWidth = PDF_PAGE_WIDTH;
const pageHeight = PDF_PAGE_HEIGHT;
const marginX = 32;
const marginTop = 34;
const marginBottom = 34;
const physicalBottom = 2;
const pageStartY = pageHeight - marginTop;
const usableWidth = pageWidth - marginX * 2;
const encoder = new TextEncoder();
const printableFirstChar = 32;
const printableLastChar = 126;
const layoutScale = {
  headerRuleGap: 1.25,
  sectionTopGap: 0.75,
  sectionRuleGap: 0.62,
  sectionContentGap: 1.45,
  entryBottomGap: 0.25,
};

type PdfFontSource = {
  baseName: string;
  data: Uint8Array;
  descriptor: TtfDescriptor;
};

type TtfDescriptor = {
  ascent: number;
  bbox: [number, number, number, number];
  capHeight: number;
  descent: number;
  flags: number;
  italicAngle: number;
  stemV: number;
  widths: number[];
};

export async function generateResumePdf(options: GenerateResumePdfOptions): Promise<GenerateResumePdfResult> {
  const fonts = await resolvePdfFonts(options.fonts);
  const preparedFonts = preparePdfFonts(fonts);
  const layout = buildResumeLayout(options.data);
  const content = renderContentPages(layout);
  return { pdf: buildPdfDocument(content, preparedFonts), layout };
}

async function resolvePdfFonts(fonts: PdfFontInput): Promise<PdfFontBytes> {
  if (typeof fonts !== "function") return fonts;
  try {
    return await fonts();
  } catch (cause) {
    if (cause instanceof PdfFontError) throw cause;
    throw new PdfFontError(`PDF font loader failed: ${cause instanceof Error ? cause.message : String(cause)}`, {
      cause,
    });
  }
}

export function buildResumeLayout(data: ResumeData) {
  const normalized = normalizeResumeData(data);
  return fitResumeLayout(normalized);
}

export function analyzePdfLayout(data: ResumeData): PdfLayoutAnalysis {
  return buildResumeLayout(data).analysis;
}

const PDF_FONT_BASE_NAMES: Record<PdfLine["font"], string> = {
  regular: "CalibriPDF-Regular",
  bold: "CalibriPDF-Bold",
  italic: "CalibriPDF-Italic",
};

const TTF_MAGIC = [0x00, 0x01, 0x00, 0x00];

function preparePdfFonts(fonts: PdfFontBytes): Record<PdfLine["font"], PdfFontSource> {
  if (!fonts || typeof fonts !== "object") {
    throw new PdfFontError("PDF font source must provide regular, bold, and italic TrueType byte arrays.");
  }

  const prepared = {} as Record<PdfLine["font"], PdfFontSource>;
  const styles: Array<PdfLine["font"]> = ["regular", "bold", "italic"];

  for (const style of styles) {
    const bytes = fonts[style];
    if (!(bytes instanceof Uint8Array)) {
      throw new PdfFontError(`Missing PDF font bytes for "${style}". Provide raw TrueType data for every style.`);
    }
    if (bytes.byteLength < 12) {
      throw new PdfFontError(
        `Invalid PDF font bytes for "${style}": expected TrueType data, received ${bytes.byteLength} byte(s).`,
      );
    }
    if (!TTF_MAGIC.every((byte, index) => bytes[index] === byte)) {
      throw new PdfFontError(`Invalid PDF font bytes for "${style}": not a TrueType font (bad sfnt version).`);
    }

    try {
      prepared[style] = {
        baseName: PDF_FONT_BASE_NAMES[style],
        data: bytes,
        descriptor: parseTtfDescriptor(bytes, style),
      };
    } catch (cause) {
      throw new PdfFontError(
        `Invalid PDF font bytes for "${style}": ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      );
    }
  }

  return prepared;
}

function fitResumeLayout(data: ResumeData) {
  const minimumLayout = layoutResume(data, PDF_MIN_FONT_SIZE);
  if (!fitsOnPage(minimumLayout)) return withAnalysis(minimumLayout);

  const maximumLayout = layoutResume(data, PDF_MAX_FONT_SIZE);
  if (fitsOnPage(maximumLayout)) return withAnalysis(maximumLayout);

  let low = PDF_MIN_FONT_SIZE;
  let high = PDF_MAX_FONT_SIZE;

  for (let index = 0; index < 14; index += 1) {
    const mid = (low + high) / 2;
    const state = layoutResume(data, mid);
    if (fitsOnPage(state)) low = mid;
    else high = mid;
  }

  // Round down so the displayed/exported size never crosses the fit boundary.
  return withAnalysis(layoutResume(data, Math.floor(low * 100) / 100));
}

function layoutResume(data: ResumeData, fontSize: number) {
  const state: PdfLayout = {
    lines: [],
    rules: [],
    dots: [],
    y: pageStartY,
    page: 0,
    fontSize,
    analysis: emptyAnalysis(fontSize),
  };

  const nameSize = fontSize * 1.85;
  const headerSize = fontSize * 0.98;
  drawCentered(state, data.contact.fullName.toUpperCase(), "bold", nameSize);
  drawCentered(state, data.contact.headline, "regular", headerSize);
  drawCentered(
    state,
    [data.contact.location, data.contact.email, data.contact.phone, data.contact.links].filter(Boolean).join(" | "),
    "regular",
    headerSize,
  );
  state.y -= fontSize * 0.7;
  rule(state);
  state.y -= fontSize * layoutScale.headerRuleGap;

  section(state, "SUMMARY", firstParagraphHeight(data.summary, state.fontSize));
  paragraph(state, data.summary);

  if (data.experience.length > 0) {
    section(state, "EXPERIENCE", entryHeadingHeight(data.experience[0], state.fontSize));
    data.experience.forEach((item) => entry(state, item));
  }

  if (data.projects.length > 0) {
    section(state, "PROJECTS", entryHeadingHeight(data.projects[0], state.fontSize));
    data.projects.forEach((item) => entry(state, item));
  }

  if (data.education.length > 0) {
    section(state, "EDUCATION", educationHeadingHeight(data.education[0], state.fontSize));
    data.education.forEach((item) => {
      ensureSpace(state, educationHeadingHeight(item, state.fontSize));
      twoColumn(state, item.school, item.location, "bold");
      twoColumn(state, item.degree, [item.start, item.end].filter(Boolean).join(" - "), "italic");
      splitLines(item.details).forEach((line) => paragraph(state, line));
      state.y -= fontSize * 0.2;
    });
  }

  if (data.hardSkills.length > 0 || data.softSkills.length > 0 || data.languages.length > 0) {
    section(state, "SKILLS & LANGUAGES", textBlockHeight(1, state.fontSize));
    if (data.hardSkills.length > 0) labeledParagraph(state, "Hard skills:", data.hardSkills.join(", "));
    if (data.softSkills.length > 0) labeledParagraph(state, "Soft skills:", data.softSkills.join(", "));
    if (data.languages.length > 0) labeledParagraph(state, "Languages:", data.languages.join(", "));
  }

  return state;
}

function fitsOnPage(layout: PdfLayout) {
  return layoutPageCount(layout) === 1;
}

function withAnalysis(layout: PdfLayout) {
  const availableHeight = pageHeight - marginTop - marginBottom;
  const pageCount = layoutPageCount(layout);
  const physicalPageCapacity = pageStartY - physicalBottom;
  const lastPageUsedHeight = pageStartY - lowestDrawnY(layout, pageCount - 1);
  const usedHeight = (pageCount - 1) * physicalPageCapacity + lastPageUsedHeight;
  // The 34pt bottom margin is an advisory readability target. Pagination only
  // occurs at the physical safe boundary so valid page content is never lost.
  const overflowByPoints = Math.max(0, usedHeight - physicalPageCapacity);
  const ratio = usedHeight / availableHeight;
  const fitsOnePage = pageCount === 1;
  layout.analysis = {
    fitsOnePage,
    pageCount,
    fontSize: layout.fontSize,
    density: fitsOnePage ? (ratio <= 0.88 ? "comfortable" : "tight") : "overflow",
    usedHeight,
    availableHeight,
    overflowByPoints,
  };
  return layout;
}

function layoutPageCount(layout: PdfLayout) {
  return Math.max(
    1,
    ...layout.lines.map((line) => line.page + 1),
    ...layout.rules.map((rule) => rule.page + 1),
    ...layout.dots.map((dot) => dot.page + 1),
  );
}

function lowestDrawnY(layout: PdfLayout, page: number) {
  return Math.min(
    pageStartY,
    ...layout.lines.filter((line) => line.page === page).map((line) => line.y - textDescent(line.size)),
    ...layout.rules.filter((rule) => rule.page === page).map((rule) => rule.y),
    ...layout.dots.filter((dot) => dot.page === page).map((dot) => dot.y - dot.radius),
  );
}

function emptyAnalysis(fontSize: number): PdfLayoutAnalysis {
  return {
    fitsOnePage: true,
    pageCount: 1,
    fontSize,
    density: "comfortable",
    usedHeight: 0,
    availableHeight: pageHeight - marginTop - marginBottom,
    overflowByPoints: 0,
  };
}

function section(state: PdfLayout, title: string, firstContentHeight: number) {
  const sectionChromeHeight =
    state.fontSize *
    (layoutScale.sectionTopGap + layoutScale.sectionRuleGap + layoutScale.sectionContentGap);
  ensureSpace(state, sectionChromeHeight + firstContentHeight);
  state.y -= state.fontSize * layoutScale.sectionTopGap;
  addRawLine(state, title, "bold", state.fontSize * 1.02, marginX, state.y);
  state.y -= state.fontSize * layoutScale.sectionRuleGap;
  rule(state);
  state.y -= state.fontSize * layoutScale.sectionContentGap;
}

function entry(state: PdfLayout, item: ResumeItem) {
  ensureSpace(state, entryHeadingHeight(item, state.fontSize));
  twoColumn(state, item.organization, item.location, "bold");
  twoColumn(state, item.role, [item.start, item.end].filter(Boolean).join(" - "), "italic");
  if (item.impact) paragraph(state, item.impact, "italic");
  item.bullets.filter(Boolean).forEach((bullet) => bulletLine(state, bullet));
  state.y -= state.fontSize * layoutScale.entryBottomGap;
}

function labeledParagraph(state: PdfLayout, label: string, text: string) {
  addLine(state, label, "bold", state.fontSize, marginX);
  paragraph(state, text);
}

function paragraph(state: PdfLayout, text: string, font: PdfLine["font"] = "regular") {
  wrapText(text, usableWidth, state.fontSize, font).forEach((line) => addLine(state, line, font, state.fontSize, marginX));
}

function bulletLine(state: PdfLayout, text: string) {
  const dotX = marginX + state.fontSize * 0.8;
  const textX = marginX + state.fontSize * 1.85;
  const width = pageWidth - marginX - textX;
  const lines = wrapText(text, width, state.fontSize, "regular");
  lines.forEach((line, index) => {
    ensureTextLine(state, state.fontSize);
    if (index === 0) {
      state.dots.push({
        x: dotX,
        y: state.y + state.fontSize * 0.32,
        radius: state.fontSize * 0.14,
        page: state.page,
      });
    }
    addRawLine(state, line, "regular", state.fontSize, textX, state.y);
    state.y -= lineHeight(state.fontSize);
  });
}

function twoColumn(state: PdfLayout, left: string, right: string, font: PdfLine["font"]) {
  const rightWidth = right ? textWidth(right, state.fontSize, "regular") : 0;
  const leftWidth = usableWidth - rightWidth - 14;
  const leftLines = twoColumnLines(left, right, leftWidth, state.fontSize, font);

  leftLines.forEach((line, index) => {
    ensureTextLine(state, state.fontSize);
    addRawLine(state, line, font, state.fontSize, marginX, state.y);
    if (index === 0 && right) {
      addRawLine(state, right, "regular", state.fontSize, pageWidth - marginX, state.y, "end");
    }
    state.y -= lineHeight(state.fontSize);
  });
}

function twoColumnLines(left: string, right: string, leftWidth: number, size: number, font: PdfLine["font"]) {
  const lines = wrapText(left, leftWidth, size, font);
  return lines.length > 0 ? lines : right ? [""] : [];
}

function twoColumnLineCount(left: string, right: string, size: number, font: PdfLine["font"]) {
  const rightWidth = right ? textWidth(right, size, "regular") : 0;
  return twoColumnLines(left, right, usableWidth - rightWidth - 14, size, font).length;
}

function entryHeadingHeight(item: ResumeItem, size: number) {
  const lineCount =
    twoColumnLineCount(item.organization, item.location, size, "bold") +
    twoColumnLineCount(item.role, [item.start, item.end].filter(Boolean).join(" - "), size, "italic");
  return textBlockHeight(lineCount, size);
}

function educationHeadingHeight(
  item: ResumeData["education"][number],
  size: number,
) {
  const lineCount =
    twoColumnLineCount(item.school, item.location, size, "bold") +
    twoColumnLineCount(item.degree, [item.start, item.end].filter(Boolean).join(" - "), size, "italic");
  return textBlockHeight(lineCount, size);
}

function firstParagraphHeight(text: string, size: number) {
  return text.trim() ? textBlockHeight(1, size) : 0;
}

function textBlockHeight(lineCount: number, size: number) {
  return lineCount > 0 ? (lineCount - 1) * lineHeight(size) + textDescent(size) : 0;
}

function ensureTextLine(state: PdfLayout, size: number) {
  ensureSpace(state, textDescent(size));
}

function ensureSpace(state: PdfLayout, visualHeight: number) {
  if (state.y - visualHeight >= physicalBottom) return;
  // Oversized blocks are allowed to split through their individual line checks;
  // avoid creating an empty page when even a fresh page cannot hold the group.
  if (state.y < pageStartY - 0.01) newPage(state);
}

function newPage(state: PdfLayout) {
  state.page += 1;
  state.y = pageStartY;
}

function drawCentered(state: PdfLayout, text: string, font: PdfLine["font"], size: number) {
  if (!text) return;
  const x = (pageWidth - textWidth(text, size, font)) / 2;
  addLine(state, text, font, size, x);
}

function addLine(state: PdfLayout, text: string, font: PdfLine["font"], size: number, x: number) {
  ensureTextLine(state, size);
  addRawLine(state, text, font, size, x, state.y);
  state.y -= lineHeight(size);
}

function addRawLine(
  state: PdfLayout,
  text: string,
  font: PdfLine["font"],
  size: number,
  x: number,
  y: number,
  align: PdfLine["align"] = "start",
) {
  if (!text) return;
  state.lines.push({ text, font, size, x, y, page: state.page, align });
}

function rule(state: PdfLayout) {
  state.rules.push({ x1: marginX, x2: pageWidth - marginX, y: state.y, page: state.page });
}

function wrapText(text: string, maxWidth: number, size: number, font: PdfLine["font"]) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";

  words.forEach((word) => {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size, font) <= maxWidth || !line) {
      line = next;
    } else {
      lines.push(line);
      line = word;
    }
  });

  if (line) lines.push(line);
  return lines;
}

function lineHeight(size: number) {
  return size * 1.36;
}

function textDescent(size: number) {
  return Math.max(1, size * 0.24);
}

function textWidth(text: string, size: number, font: PdfLine["font"]) {
  const factor = font === "bold" ? 0.48 : font === "italic" ? 0.46 : 0.44;
  return toPdfText(text).length * size * factor;
}

function splitLines(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function renderContentPages(state: PdfLayout) {
  const pageCount = layoutPageCount(state);
  const pages = Array.from({ length: pageCount }, () => ["0 0 0 rg", "0.5 w"]);

  state.rules.forEach((item) => {
    pages[item.page].push(`${n(item.x1)} ${n(item.y)} m ${n(item.x2)} ${n(item.y)} l S`);
  });

  state.dots.forEach((dot) => {
    pages[dot.page].push(circle(dot.x, dot.y, dot.radius));
  });

  state.lines.forEach((line) => {
    const font = line.font === "bold" ? "F2" : line.font === "italic" ? "F3" : "F1";
    const x = line.align === "end" ? line.x - textWidth(line.text, line.size, line.font) : line.x;
    pages[line.page].push(
      `BT /${font} ${n(line.size)} Tf ${n(x)} ${n(line.y)} Td (${escapePdf(line.text)}) Tj ET`,
    );
  });

  return pages.map((commands) => commands.join("\n"));
}

function circle(x: number, y: number, radius: number) {
  const control = radius * 0.5522847498;
  const x0 = x - radius;
  const x1 = x - control;
  const x2 = x + control;
  const x3 = x + radius;
  const y0 = y - radius;
  const y1 = y - control;
  const y2 = y + control;
  const y3 = y + radius;
  return `${n(x)} ${n(y3)} m ${n(x2)} ${n(y3)} ${n(x3)} ${n(y2)} ${n(x3)} ${n(y)} c ${n(x3)} ${n(y1)} ${n(x2)} ${n(y0)} ${n(x)} ${n(y0)} c ${n(x1)} ${n(y0)} ${n(x0)} ${n(y1)} ${n(x0)} ${n(y)} c ${n(x0)} ${n(y2)} ${n(x1)} ${n(y3)} ${n(x)} ${n(y3)} c f`;
}

function buildPdfDocument(contents: string[], fonts: Record<PdfLine["font"], PdfFontSource>) {
  const pageCount = contents.length;
  const firstPageObject = 3;
  const firstContentObject = firstPageObject + pageCount;
  const fontObjectStart = firstContentObject + pageCount;
  const regular = fontObjects(fonts.regular, fontObjectStart);
  const bold = fontObjects(fonts.bold, fontObjectStart + 4);
  const italic = fontObjects(fonts.italic, fontObjectStart + 8);
  const pageObjects = contents.map((_, index) =>
    pdfText(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontObjectStart} 0 R /F2 ${fontObjectStart + 4} 0 R /F3 ${fontObjectStart + 8} 0 R >> >> /Contents ${firstContentObject + index} 0 R >>`,
    ),
  );
  const contentObjects = contents.map((content) => pdfStream(encoder.encode(content), ""));
  const pageKids = pageObjects.map((_, index) => `${firstPageObject + index} 0 R`).join(" ");
  const objects: PdfObject[] = [
    pdfText("<< /Type /Catalog /Pages 2 0 R >>"),
    pdfText(`<< /Type /Pages /Kids [${pageKids}] /Count ${pageCount} >>`),
    ...pageObjects,
    ...contentObjects,
    ...regular,
    ...bold,
    ...italic,
  ];

  return writePdf(objects);
}

type PdfObject = {
  body: Uint8Array;
};

function fontObjects(font: PdfFontSource, fontObjectNumber: number): PdfObject[] {
  const descriptorObjectNumber = fontObjectNumber + 1;
  const fileObjectNumber = fontObjectNumber + 2;
  const toUnicodeObjectNumber = fontObjectNumber + 3;
  const descriptor = font.descriptor;
  const widths = descriptor.widths.map((width) => n(width)).join(" ");
  const bbox = descriptor.bbox.map((value) => n(value)).join(" ");

  return [
    pdfText(
      `<< /Type /Font /Subtype /TrueType /BaseFont /${font.baseName} /FirstChar ${printableFirstChar} /LastChar ${printableLastChar} /Widths [${widths}] /Encoding /WinAnsiEncoding /FontDescriptor ${descriptorObjectNumber} 0 R /ToUnicode ${toUnicodeObjectNumber} 0 R >>`,
    ),
    pdfText(
      `<< /Type /FontDescriptor /FontName /${font.baseName} /Flags ${descriptor.flags} /FontBBox [${bbox}] /ItalicAngle ${descriptor.italicAngle} /Ascent ${n(descriptor.ascent)} /Descent ${n(descriptor.descent)} /CapHeight ${n(descriptor.capHeight)} /StemV ${descriptor.stemV} /FontFile2 ${fileObjectNumber} 0 R >>`,
    ),
    pdfStream(font.data, `/Length1 ${font.data.length}`),
    pdfStream(encoder.encode(buildToUnicodeCMap(font.baseName)), ""),
  ];
}

function buildToUnicodeCMap(fontName: string) {
  const mappings: string[] = [];
  for (let charCode = printableFirstChar; charCode <= printableLastChar; charCode += 1) {
    const hex = charCode.toString(16).toUpperCase().padStart(2, "0");
    const unicode = charCode.toString(16).toUpperCase().padStart(4, "0");
    mappings.push(`<${hex}> <${unicode}>`);
  }

  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /${fontName}-ToUnicode def
/CMapType 2 def
1 begincodespacerange
<00> <FF>
endcodespacerange
${mappings.length} beginbfchar
${mappings.join("\n")}
endbfchar
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

function pdfText(value: string): PdfObject {
  return { body: encoder.encode(value) };
}

function pdfStream(data: Uint8Array, extraDictionary: string) {
  const head = encoder.encode(`<< /Length ${data.length}${extraDictionary ? ` ${extraDictionary}` : ""} >>\nstream\n`);
  const tail = encoder.encode("\nendstream");
  return { body: concatBytes([head, data, tail]) };
}

function writePdf(objects: PdfObject[]) {
  const chunks: Uint8Array[] = [encoder.encode("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")];
  const offsets = [0];
  let length = chunks[0].length;

  objects.forEach((object, index) => {
    offsets.push(length);
    const prefix = encoder.encode(`${index + 1} 0 obj\n`);
    const suffix = encoder.encode("\nendobj\n");
    chunks.push(prefix, object.body, suffix);
    length += prefix.length + object.body.length + suffix.length;
  });

  const xrefOffset = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  chunks.push(encoder.encode(xref));

  return concatBytes(chunks);
}

function concatBytes(chunks: Uint8Array[]) {
  const size = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  chunks.forEach((chunk) => {
    output.set(chunk, offset);
    offset += chunk.length;
  });
  return output;
}

function parseTtfDescriptor(data: Uint8Array, style: PdfLine["font"]): TtfDescriptor {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tables = readTtfTables(view);
  const head = requiredTable(tables, "head");
  const hhea = requiredTable(tables, "hhea");
  const hmtx = requiredTable(tables, "hmtx");
  const maxp = requiredTable(tables, "maxp");
  const cmap = requiredTable(tables, "cmap");
  const unitsPerEm = readUint16(view, head.offset + 18);
  const scale = 1000 / unitsPerEm;
  const numGlyphs = readUint16(view, maxp.offset + 4);
  const numberOfHMetrics = readUint16(view, hhea.offset + 34);
  const glyphMap = readCmapFormat4(view, cmap.offset);
  const advances = readAdvanceWidths(view, hmtx.offset, numberOfHMetrics, numGlyphs);
  const widths: number[] = [];

  for (let charCode = printableFirstChar; charCode <= printableLastChar; charCode += 1) {
    const glyphIndex = glyphMap(charCode);
    const advance = advances[Math.min(glyphIndex, advances.length - 1)] ?? advances[0] ?? unitsPerEm * 0.5;
    widths.push(Math.round(advance * scale));
  }

  const xMin = readInt16(view, head.offset + 36) * scale;
  const yMin = readInt16(view, head.offset + 38) * scale;
  const xMax = readInt16(view, head.offset + 40) * scale;
  const yMax = readInt16(view, head.offset + 42) * scale;
  const ascent = readInt16(view, hhea.offset + 4) * scale;
  const descent = readInt16(view, hhea.offset + 6) * scale;

  return {
    ascent,
    bbox: [xMin, yMin, xMax, yMax],
    capHeight: ascent,
    descent,
    flags: style === "italic" ? 98 : 34,
    italicAngle: style === "italic" ? -12 : 0,
    stemV: style === "bold" ? 120 : 80,
    widths,
  };
}

function readTtfTables(view: DataView) {
  const numTables = readUint16(view, 4);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let index = 0; index < numTables; index += 1) {
    const record = 12 + index * 16;
    const tag = readTag(view, record);
    tables.set(tag, {
      offset: readUint32(view, record + 8),
      length: readUint32(view, record + 12),
    });
  }
  return tables;
}

function requiredTable(tables: Map<string, { offset: number; length: number }>, tag: string) {
  const table = tables.get(tag);
  if (!table) throw new Error(`Invalid TTF: missing ${tag}`);
  return table;
}

function readAdvanceWidths(view: DataView, offset: number, numberOfHMetrics: number, numGlyphs: number) {
  const advances: number[] = [];
  let lastAdvance = 0;
  for (let index = 0; index < numberOfHMetrics; index += 1) {
    lastAdvance = readUint16(view, offset + index * 4);
    advances.push(lastAdvance);
  }
  while (advances.length < numGlyphs) advances.push(lastAdvance);
  return advances;
}

function readCmapFormat4(view: DataView, cmapOffset: number) {
  const numTables = readUint16(view, cmapOffset + 2);
  let subtableOffset = 0;

  for (let index = 0; index < numTables; index += 1) {
    const record = cmapOffset + 4 + index * 8;
    const platformId = readUint16(view, record);
    const encodingId = readUint16(view, record + 2);
    const offset = readUint32(view, record + 4);
    const format = readUint16(view, cmapOffset + offset);
    if (format === 4 && platformId === 3 && (encodingId === 1 || encodingId === 0)) {
      subtableOffset = cmapOffset + offset;
      break;
    }
    if (!subtableOffset && format === 4) subtableOffset = cmapOffset + offset;
  }

  if (!subtableOffset) throw new Error("Invalid TTF: missing cmap format 4");

  const segCount = readUint16(view, subtableOffset + 6) / 2;
  const endCodeOffset = subtableOffset + 14;
  const startCodeOffset = endCodeOffset + segCount * 2 + 2;
  const idDeltaOffset = startCodeOffset + segCount * 2;
  const idRangeOffsetOffset = idDeltaOffset + segCount * 2;

  return (charCode: number) => {
    for (let index = 0; index < segCount; index += 1) {
      const endCode = readUint16(view, endCodeOffset + index * 2);
      const startCode = readUint16(view, startCodeOffset + index * 2);
      if (charCode < startCode || charCode > endCode) continue;

      const idDelta = readInt16(view, idDeltaOffset + index * 2);
      const idRangeOffsetAddress = idRangeOffsetOffset + index * 2;
      const idRangeOffset = readUint16(view, idRangeOffsetAddress);
      if (idRangeOffset === 0) return (charCode + idDelta) & 0xffff;

      const glyphAddress = idRangeOffsetAddress + idRangeOffset + (charCode - startCode) * 2;
      const glyphIndex = readUint16(view, glyphAddress);
      return glyphIndex === 0 ? 0 : (glyphIndex + idDelta) & 0xffff;
    }
    return 0;
  };
}

function readTag(view: DataView, offset: number) {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function readUint16(view: DataView, offset: number) {
  return view.getUint16(offset, false);
}

function readInt16(view: DataView, offset: number) {
  return view.getInt16(offset, false);
}

function readUint32(view: DataView, offset: number) {
  return view.getUint32(offset, false);
}

function escapePdf(value: string) {
  return toPdfText(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function toPdfText(value: string) {
  return value
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/•/g, "-")
    .replace(/[^\x20-\x7e]/g, "");
}

function n(value: number) {
  return value.toFixed(2).replace(/\.?0+$/, "");
}
