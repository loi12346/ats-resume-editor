import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  PDF_MIN_FONT_SIZE,
  PDF_PAGE_HEIGHT,
  analyzePdfLayout,
  buildPdf,
  buildResumeLayout,
} from "../src/lib/pdf";
import { analyzeResumeHealth } from "../src/lib/resumeHealth";
import type { ResumeData, ResumeItem } from "../src/lib/types";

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

function longEntry(index: number): ResumeItem {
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

describe("PDF layout and pagination", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports overflow at exactly the 8pt layout floor", () => {
    const data = overflowingResume();
    const analysis = analyzePdfLayout(data);
    const layout = buildResumeLayout(data);

    expect(PDF_MIN_FONT_SIZE).toBe(8);
    expect(analysis.fitsOnePage).toBe(false);
    expect(analysis.pageCount).toBeGreaterThan(1);
    expect(analysis.fontSize).toBe(PDF_MIN_FONT_SIZE);
    expect(analysis.density).toBe("overflow");
    expect(analysis.overflowByPoints).toBeGreaterThan(0);
    expect(layout.analysis).toEqual(analysis);
  });

  it("exports overflowing content across physical A4 pages without clipping text", async () => {
    stubPdfFonts();

    const data = overflowingResume();
    const layout = buildResumeLayout(data);
    const pdf = await buildPdf(data);
    const source = Buffer.from(pdf).toString("latin1");
    const pageCount = source.match(/\/Type \/Page\b/g)?.length ?? 0;
    const textYCoordinates = [...source.matchAll(/BT \/F\d [\d.]+ Tf [-\d.]+ ([-\d.]+) Td/g)].map(
      (match) => Number(match[1]),
    );

    expect(pageCount).toBeGreaterThan(1);
    expect(source).toContain(`/Count ${pageCount}`);
    expect(source).toContain("measurable12-74");
    expect(textYCoordinates.length).toBeGreaterThan(0);
    expect(Math.min(...textYCoordinates)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...textYCoordinates)).toBeLessThanOrEqual(PDF_PAGE_HEIGHT);

    // Every laid-out text primitive survives pagination and reaches a content stream.
    layout.lines.forEach((line) => expect(source).toContain(`(${line.text})`));
  });

  it("keeps page-aware primitives inside safe bounds and preserves related blocks", () => {
    const layout = buildResumeLayout(overflowingResume());
    const pageCount = Math.max(...layout.lines.map((line) => line.page)) + 1;

    expect(pageCount).toBeGreaterThan(1);
    layout.lines.forEach((line) => {
      expect(line.page).toBeGreaterThanOrEqual(0);
      expect(line.y).toBeLessThanOrEqual(PDF_PAGE_HEIGHT - 34);
      expect(line.y - line.size * 0.24).toBeGreaterThanOrEqual(0);
    });
    layout.rules.forEach((rule) => {
      expect(rule.page).toBeGreaterThanOrEqual(0);
      expect(rule.y).toBeGreaterThanOrEqual(0);
      expect(rule.y).toBeLessThanOrEqual(PDF_PAGE_HEIGHT - 34);
    });
    layout.dots.forEach((dot) => {
      expect(dot.page).toBeGreaterThanOrEqual(0);
      expect(dot.y - dot.radius).toBeGreaterThanOrEqual(0);
      expect(dot.y + dot.radius).toBeLessThanOrEqual(PDF_PAGE_HEIGHT - 34);
      expect(
        layout.lines.some(
          (line) => line.page === dot.page && Math.abs(dot.y - (line.y + line.size * 0.32)) < 0.01,
        ),
      ).toBe(true);
    });

    layout.lines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /^(SUMMARY|EXPERIENCE|PROJECTS|EDUCATION|SKILLS & LANGUAGES)$/.test(line.text))
      .forEach(({ line: heading, index }) => {
        const firstContentLine = layout.lines[index + 1];
        expect(firstContentLine?.page).toBe(heading.page);
        expect(
          layout.rules.some(
            (rule) =>
              rule.page === heading.page &&
              rule.y < heading.y &&
              (!firstContentLine || rule.y > firstContentLine.y),
          ),
        ).toBe(true);
      });

    for (let index = 1; index <= 12; index += 1) {
      const organizationIndex = layout.lines.findIndex((line) => line.text === `Organization ${index}`);
      const role = layout.lines.slice(organizationIndex + 1).find((line) => line.text === "Senior Engineer");
      expect(organizationIndex).toBeGreaterThanOrEqual(0);
      expect(role?.page).toBe(layout.lines[organizationIndex].page);
    }
  });

  it("writes valid references for every generated PDF page and content stream", async () => {
    stubPdfFonts();
    const source = Buffer.from(await buildPdf(overflowingResume())).toString("latin1");
    const pagesRoot = source.match(/2 0 obj\n<< \/Type \/Pages \/Kids \[([^\]]+)] \/Count (\d+) >>/);

    expect(pagesRoot).not.toBeNull();
    const kids = [...(pagesRoot?.[1].matchAll(/(\d+) 0 R/g) ?? [])].map((match) => Number(match[1]));
    expect(kids).toHaveLength(Number(pagesRoot?.[2]));

    kids.forEach((pageObjectNumber) => {
      const pageObject = source.match(
        new RegExp(`${pageObjectNumber} 0 obj\\n(<< \/Type \/Page [^\\n]+ >>)\\nendobj`),
      )?.[1];
      expect(pageObject).toBeDefined();

      const contentObjectNumber = Number(pageObject?.match(/\/Contents (\d+) 0 R/)?.[1]);
      expect(contentObjectNumber).toBeGreaterThan(0);
      expect(source).toMatch(new RegExp(`${contentObjectNumber} 0 obj\\n<< \/Length \\d+ >>\\nstream\\n`));

      for (const fontName of ["F1", "F2", "F3"]) {
        const fontObjectNumber = Number(pageObject?.match(new RegExp(`\/${fontName} (\\d+) 0 R`))?.[1]);
        expect(fontObjectNumber).toBeGreaterThan(0);
        expect(source).toMatch(new RegExp(`${fontObjectNumber} 0 obj\\n<< \/Type \/Font `));
      }
    });
  });

  it("exports one page when content crosses the 34pt advisory margin but remains on the physical page", async () => {
    const data = baseResume();
    let layout = buildResumeLayout(data);
    let foundAdvisoryMarginCase = false;

    for (let wordCount = 50; wordCount <= 2_000; wordCount += 10) {
      data.summary = Array.from({ length: wordCount }, (_, index) => `word${index}`).join(" ");
      const candidate = buildResumeLayout(data);
      const lowestDrawnY = Math.min(
        ...candidate.lines.map((line) => line.y - line.size * 0.24),
        ...candidate.rules.map((rule) => rule.y),
        ...candidate.dots.map((dot) => dot.y - dot.radius),
      );
      if (candidate.analysis.fitsOnePage && lowestDrawnY >= 0 && lowestDrawnY < 34) {
        layout = candidate;
        foundAdvisoryMarginCase = true;
        break;
      }
    }

    const lowestDrawnY = Math.min(
      ...layout.lines.map((line) => line.y - line.size * 0.24),
      ...layout.rules.map((rule) => rule.y),
      ...layout.dots.map((dot) => dot.y - dot.radius),
    );
    expect(foundAdvisoryMarginCase).toBe(true);
    expect(lowestDrawnY).toBeGreaterThanOrEqual(0);
    expect(lowestDrawnY).toBeLessThan(34);
    expect(layout.analysis.fitsOnePage).toBe(true);
    expect(layout.analysis.pageCount).toBe(1);
    expect(layout.analysis.overflowByPoints).toBe(0);

    stubPdfFonts();
    const source = Buffer.from(await buildPdf(data)).toString("latin1");
    expect(source.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(source).toContain("/Count 1");
  });

  it("surfaces overflow as a non-blocking warning with the content-heavy section", () => {
    const health = analyzeResumeHealth(overflowingResume());

    expect(health.fitsOnePage).toBe(false);
    expect(health.fontSize).toBe(PDF_MIN_FONT_SIZE);
    expect(health.mostVerboseSection).toBe("experience");
    expect(health.issues).toContainEqual(
      expect.objectContaining({
        code: "pdf_overflow",
        severity: "warning",
        section: "experience",
        message: expect.stringContaining("PDF export remains available"),
      }),
    );
  });

  it("builds one readable PDF page with extractable text for a fitting resume", async () => {
    stubPdfFonts();

    const pdf = await buildPdf(baseResume());
    const source = Buffer.from(pdf).toString("latin1");

    expect(source.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(source).toContain("/Count 1");
    expect(source).toContain("(KATHERINE JOHNSON)");
    expect(source).toContain("(Turns complex calculations into clear and reliable decisions.)");
  });
});

function stubPdfFonts() {
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const relativePath = String(input).replace(/^https?:\/\/[^/]+\//, "").replace(/^\//, "");
    const bytes = new Uint8Array(await readFile(join(process.cwd(), "public", relativePath)));
    return new Response(bytes, { status: 200 });
  });
}
