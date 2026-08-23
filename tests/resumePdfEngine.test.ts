import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  generateResumePdf,
  PDF_PAGE_HEIGHT,
  PdfFontError,
} from "../src/lib/resumePdfEngine";
import { loadNodePdfFonts } from "../src/lib/resumePdfNode";
import type { PdfFontBytes } from "../src/lib/resumePdfEngine";
import type { ResumeData } from "../src/lib/types";

function baseResume(): ResumeData {
  return {
    contact: {
      fullName: "Katherine Johnson",
      headline: "Senior Analyst",
      location: "Hampton, VA",
      email: "katherine@example.com",
      phone: "",
      links: "",
    },
    summary: "Turns complex calculations into clear and reliable decisions.",
    hardSkills: ["Data analysis", "Python"],
    softSkills: ["Communication"],
    languages: ["English"],
    experience: [],
    projects: [],
    education: [],
  };
}

function longEntry(index: number): ResumeData["experience"][number] {
  const longBullet = Array.from(
    { length: 75 },
    (_, wordIndex) => `measurable${index}-${wordIndex}`,
  ).join(" ");
  return {
    id: `exp-${index}`,
    organization: `Organization ${index}`,
    role: "Senior Engineer",
    location: "Remote",
    start: "2020",
    end: "Present",
    keywords: "",
    impact: "",
    originalDescription: "",
    bullets: [longBullet, longBullet, longBullet],
  };
}

function overflowingResume(): ResumeData {
  return {
    ...baseResume(),
    experience: Array.from({ length: 12 }, (_, index) => longEntry(index + 1)),
  };
}

async function diskFonts(): Promise<PdfFontBytes> {
  const dir = join(process.cwd(), "public", "fonts");
  const [regular, bold, italic] = await Promise.all([
    readFile(join(dir, "calibri-regular.ttf")),
    readFile(join(dir, "calibri-bold.ttf")),
    readFile(join(dir, "calibri-italic.ttf")),
  ]);
  return {
    regular: new Uint8Array(regular),
    bold: new Uint8Array(bold),
    italic: new Uint8Array(italic),
  };
}

describe("headless resume PDF engine contract", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("generates a valid single-page PDF with embedded fonts and extractable text from plain ResumeData", async () => {
    // No fetch stub: network globals must be irrelevant to the engine.
    const { pdf, layout } = await generateResumePdf({ data: baseResume(), fonts: await diskFonts() });
    const source = Buffer.from(pdf).toString("latin1");

    expect(pdf).toBeInstanceOf(Uint8Array);
    expect(source.startsWith("%PDF-1.4")).toBe(true);
    expect(source.trimEnd().endsWith("%%EOF"));
    expect(source.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(source).toContain("/Count 1");
    expect(layout.analysis.pageCount).toBe(1);
    expect(layout.analysis.fitsOnePage).toBe(true);

    // Fonts are fully embedded with Unicode extraction maps.
    for (const baseName of ["CalibriPDF-Regular", "CalibriPDF-Bold", "CalibriPDF-Italic"]) {
      expect(source).toContain(`/BaseFont /${baseName}`);
      expect(source).toContain("/Subtype /TrueType");
      expect(source).toContain("/FontFile2");
      expect(source).toContain(`/CMapName /${baseName}-ToUnicode def`);
    }

    // English text is present and mapped for extraction.
    expect(source).toContain("(KATHERINE JOHNSON)");
    expect(source).toContain("(Turns complex calculations into clear and reliable decisions.)");
    expect(source).toContain("(SUMMARY)");
    expect(layout.lines.map((line) => line.text)).toContain("KATHERINE JOHNSON");
  });

  it("produces multi-page output through the same headless entry point", async () => {
    const data = overflowingResume();
    const { pdf, layout } = await generateResumePdf({ data, fonts: await diskFonts() });
    const source = Buffer.from(pdf).toString("latin1");

    const pageCount = source.match(/\/Type \/Page\b/g)?.length ?? 0;
    expect(pageCount).toBeGreaterThan(1);
    expect(layout.analysis.pageCount).toBe(pageCount);
    expect(layout.analysis.fitsOnePage).toBe(false);
    expect(layout.analysis.density).toBe("overflow");
    expect(layout.analysis.fontSize).toBe(8);
    expect(source).toContain("measurable12-74");

    const textYCoordinates = [...source.matchAll(/BT \/F\d [\d.]+ Tf [-\d.]+ ([-\d.]+) Td/g)].map(
      (match) => Number(match[1]),
    );
    expect(textYCoordinates.length).toBeGreaterThan(0);
    expect(Math.min(...textYCoordinates)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...textYCoordinates)).toBeLessThanOrEqual(PDF_PAGE_HEIGHT);
  });

  it("accepts an async font loader without touching global fetch or DOM globals", async () => {
    // Prove the engine never relies on implicit fetch: make any fetch attempt fail loudly.
    vi.stubGlobal("fetch", () => {
      throw new Error("engine must not fetch fonts itself");
    });

    const { pdf, layout } = await generateResumePdf({ data: baseResume(), fonts: diskFonts });
    const source = Buffer.from(pdf).toString("latin1");

    expect(source.startsWith("%PDF-1.4")).toBe(true);
    expect(source).toContain("(KATHERINE JOHNSON)");
    expect(layout.analysis.pageCount).toBe(1);
  });

  it("rejects a missing font style with PdfFontError instead of emitting a PDF", async () => {
    const fonts = await diskFonts();
    const incomplete = { regular: fonts.regular, bold: fonts.bold } as unknown as PdfFontBytes;

    await expect(generateResumePdf({ data: baseResume(), fonts: incomplete })).rejects.toBeInstanceOf(PdfFontError);
  });

  it("rejects non-TrueType and truncated font bytes with PdfFontError", async () => {
    const notATtf = { regular: new TextEncoder().encode("definitely not a font"), bold: new Uint8Array(16), italic: new Uint8Array(20) };
    await expect(generateResumePdf({ data: baseResume(), fonts: notATtf })).rejects.toBeInstanceOf(PdfFontError);

    const truncated = await diskFonts();
    const tooShort = { ...truncated, regular: truncated.regular.slice(0, 6) };
    await expect(generateResumePdf({ data: baseResume(), fonts: tooShort })).rejects.toBeInstanceOf(PdfFontError);
  });

  it("reports which style failed and never returns partial bytes", async () => {
    const fonts = await diskFonts();
    const corruptItalic = { ...fonts, italic: new Uint8Array([0x74, 0x72, 0x75, 0x65, 0x00, 0x01]) };

    const error = await generateResumePdf({ data: baseResume(), fonts: corruptItalic }).then(
      () => {
        throw new Error("expected rejection");
      },
      (cause: unknown) => cause,
    );

    expect(error).toBeInstanceOf(PdfFontError);
    expect((error as PdfFontError).message).toContain("italic");
  });

  it("contains no window, document, or fetch references in the engine module source", async () => {
    const source = await readFile(join(process.cwd(), "src", "lib", "resumePdfEngine.ts"), "utf8");
    expect(source).not.toMatch(/\bwindow\b/);
    expect(source).not.toMatch(/\bdocument\b/);
    expect(source).not.toMatch(/\bfetch\b/);
  });

  it("loadNodePdfFonts reads shipped assets suitable for server-side generation", async () => {
    const fonts = await loadNodePdfFonts();
    for (const style of ["regular", "bold", "italic"] as const) {
      expect(fonts[style]).toBeInstanceOf(Uint8Array);
      expect(fonts[style].byteLength).toBeGreaterThan(1000);
      expect(Array.from(fonts[style].slice(0, 4))).toEqual([0, 1, 0, 0]);
    }

    const { pdf } = await generateResumePdf({ data: baseResume(), fonts });
    expect(Buffer.from(pdf).toString("latin1").startsWith("%PDF-1.4")).toBe(true);
  });
});
