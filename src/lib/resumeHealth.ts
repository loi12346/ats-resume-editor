import { analyzePdfLayout, PDF_MIN_FONT_SIZE } from "./pdf";
import { normalizeResumeData } from "./resumeData";
import type { ResumeData, ResumeHealth, ResumeHealthIssue, ResumeSectionKey } from "./types";

export function analyzeResumeHealth(data: ResumeData): ResumeHealth {
  const normalized = normalizeResumeData(data);
  const pdf = analyzePdfLayout(normalized);
  const issues: ResumeHealthIssue[] = [];

  if (!hasRealValue(normalized.contact.fullName, ["your name", "full name"])) {
    issues.push({
      code: "missing_full_name",
      severity: "error",
      message: "Add your full name before exporting.",
      section: "header",
    });
  }

  if (!hasRealValue(normalized.contact.headline, ["target role | core strength | industry focus", "targeted headline"])) {
    issues.push({
      code: "missing_headline",
      severity: "warning",
      message: "Add a clear target headline.",
      section: "header",
    });
  }

  if (![normalized.contact.email, normalized.contact.phone, normalized.contact.links].some((value) => value.trim())) {
    issues.push({
      code: "missing_contact",
      severity: "error",
      message: "Add at least one email, phone number, or professional link.",
      section: "header",
    });
  }

  const emptyBulletCount = [...normalized.experience, ...normalized.projects].reduce(
    (count, item) => count + item.bullets.filter((bullet) => !bullet.trim()).length,
    0,
  );
  if (emptyBulletCount > 0) {
    issues.push({
      code: "empty_bullets",
      severity: "warning",
      message: `Remove or complete ${emptyBulletCount} empty bullet${emptyBulletCount === 1 ? "" : "s"}.`,
      section: "experience",
      count: emptyBulletCount,
    });
  }

  if (!pdf.fitsOnePage) {
    issues.push({
      code: "pdf_overflow",
      severity: "warning",
      message: `This resume exports as ${pdf.pageCount} pages at ${PDF_MIN_FONT_SIZE}pt. PDF export remains available.`,
      section: mostContentHeavyBodySection(normalized),
    });
  }

  const sectionWordCounts = countSectionWords(normalized);
  const entries = Object.entries(sectionWordCounts) as Array<[ResumeSectionKey, number]>;
  const mostVerboseSection = entries.reduce<[ResumeSectionKey | null, number]>(
    (largest, entry) => (entry[1] > largest[1] ? entry : largest),
    [null, 0],
  )[0];

  return {
    fitsOnePage: pdf.fitsOnePage,
    fontSize: pdf.fontSize,
    density: pdf.density,
    issues,
    sectionWordCounts,
    totalWords: entries.reduce((total, [, count]) => total + count, 0),
    mostVerboseSection,
    pdf,
  };
}

export function countSectionWords(data: ResumeData): Record<ResumeSectionKey, number> {
  const normalized = normalizeResumeData(data);
  return {
    header: countWords(
      [
        normalized.contact.fullName,
        normalized.contact.headline,
        normalized.contact.location,
        normalized.contact.email,
        normalized.contact.phone,
        normalized.contact.links,
      ].join(" "),
    ),
    summary: countWords(normalized.summary),
    experience: countWords(
      normalized.experience
        .flatMap((item) => [item.organization, item.role, item.location, item.start, item.end, item.impact, ...item.bullets])
        .join(" "),
    ),
    projects: countWords(
      normalized.projects
        .flatMap((item) => [item.organization, item.role, item.location, item.start, item.end, item.impact, ...item.bullets])
        .join(" "),
    ),
    education: countWords(
      normalized.education
        .flatMap((item) => [item.school, item.degree, item.location, item.start, item.end, item.details])
        .join(" "),
    ),
    skills: countWords([...normalized.hardSkills, ...normalized.softSkills, ...normalized.languages].join(" ")),
  };
}

export function countWords(value: string) {
  return value.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

function mostContentHeavyBodySection(data: ResumeData): ResumeSectionKey {
  const counts = countSectionWords(data);
  const bodySections: ResumeSectionKey[] = ["summary", "experience", "projects", "education", "skills"];
  return bodySections.reduce((largest, section) => (counts[section] > counts[largest] ? section : largest), "summary");
}

function hasRealValue(value: string, placeholders: string[]) {
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 && !placeholders.includes(normalized);
}
