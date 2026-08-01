import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { PdfOverflowError, PDF_MIN_FONT_SIZE, analyzePdfLayout, buildPdf, buildResumeLayout } from "../src/lib/pdf";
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

describe("strict one-page PDF layout", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports overflow at exactly the 8pt layout floor", () => {
    const data = overflowingResume();
    const analysis = analyzePdfLayout(data);
    const layout = buildResumeLayout(data);

    expect(PDF_MIN_FONT_SIZE).toBe(8);
    expect(analysis.fitsOnePage).toBe(false);
    expect(analysis.fontSize).toBe(PDF_MIN_FONT_SIZE);
    expect(analysis.density).toBe("overflow");
    expect(analysis.overflowByPoints).toBeGreaterThan(0);
    expect(layout.analysis).toEqual(analysis);
  });

  it("rejects overflowing content before attempting PDF font loading", async () => {
    const result = buildPdf(overflowingResume());

    await expect(result).rejects.toBeInstanceOf(PdfOverflowError);
    await expect(result).rejects.toMatchObject({
      analysis: {
        fitsOnePage: false,
        fontSize: PDF_MIN_FONT_SIZE,
        density: "overflow",
      },
    });
  });

  it("surfaces overflow and the content-heavy section in document health", () => {
    const health = analyzeResumeHealth(overflowingResume());

    expect(health.fitsOnePage).toBe(false);
    expect(health.fontSize).toBe(PDF_MIN_FONT_SIZE);
    expect(health.mostVerboseSection).toBe("experience");
    expect(health.issues).toContainEqual(
      expect.objectContaining({ code: "pdf_overflow", severity: "error", section: "experience" }),
    );
  });

  it("builds one readable PDF page with extractable text for a fitting resume", async () => {
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const relativePath = String(input).replace(/^https?:\/\/[^/]+\//, "").replace(/^\//, "");
      const bytes = new Uint8Array(await readFile(join(process.cwd(), "public", relativePath)));
      return new Response(bytes, { status: 200 });
    });

    const pdf = await buildPdf(baseResume());
    const source = Buffer.from(pdf).toString("latin1");

    expect(source.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(source).toContain("/Count 1");
    expect(source).toContain("(KATHERINE JOHNSON)");
    expect(source).toContain("(Turns complex calculations into clear and reliable decisions.)");
  });
});
