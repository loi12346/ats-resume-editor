import type { EducationItem, ResumeData, ResumeItem } from "./types";

export function normalizeResumeData(data: ResumeData): ResumeData {
  const legacySkills = stringList(data.skills);
  // An explicit empty hardSkills array means the user cleared it. Only fall
  // back to the legacy `skills` field when the modern field is absent.
  const hardSkills = Array.isArray(data.hardSkills) ? stringList(data.hardSkills) : legacySkills;
  const rawSoftSkills = stringList(data.softSkills);
  const existingLanguages = stringList(data.languages);
  const inferredLanguages = existingLanguages.length > 0 ? existingLanguages : rawSoftSkills.filter(isLanguageSkill);
  const softSkills = rawSoftSkills.filter((item) => !inferredLanguages.includes(item));

  return {
    contact: {
      fullName: stringValue(data.contact?.fullName),
      headline: stringValue(data.contact?.headline),
      location: clearPlaceholder(stringValue(data.contact?.location), "City, Country"),
      email: clearPlaceholder(stringValue(data.contact?.email), "email@example.com"),
      phone: clearPlaceholder(stringValue(data.contact?.phone), "+00 000 0000"),
      links: clearPlaceholder(stringValue(data.contact?.links), "LinkedIn | Portfolio | GitHub"),
    },
    summary: stringValue(data.summary),
    hardSkills,
    softSkills,
    languages: inferredLanguages,
    experience: normalizeResumeItems(data.experience, "exp"),
    projects: normalizeResumeItems(data.projects, "proj"),
    education: normalizeEducationItems(data.education),
  };
}

/**
 * Safely converts an unknown import or persisted value into ResumeData.
 * Structural failures return null so callers can isolate a damaged version
 * instead of silently replacing it with blank content.
 */
export function parseResumeData(value: unknown): ResumeData | null {
  if (!isRecord(value) || !isRecord(value.contact)) return null;
  if (typeof value.summary !== "string") return null;
  if (!Array.isArray(value.experience) || !Array.isArray(value.projects) || !Array.isArray(value.education)) return null;
  if (!Array.isArray(value.hardSkills) && !Array.isArray(value.skills)) return null;

  return normalizeResumeData({
    contact: {
      fullName: stringValue(value.contact.fullName),
      headline: stringValue(value.contact.headline),
      location: stringValue(value.contact.location),
      email: stringValue(value.contact.email),
      phone: stringValue(value.contact.phone),
      links: stringValue(value.contact.links),
    },
    summary: value.summary,
    hardSkills: Array.isArray(value.hardSkills) ? stringList(value.hardSkills) : stringList(value.skills),
    softSkills: stringList(value.softSkills),
    languages: stringList(value.languages),
    skills: Array.isArray(value.skills) ? stringList(value.skills) : undefined,
    experience: normalizeResumeItems(value.experience, "exp"),
    projects: normalizeResumeItems(value.projects, "proj"),
    education: normalizeEducationItems(value.education),
  });
}

function clearPlaceholder(value: string, placeholder: string) {
  return value.trim() === placeholder ? "" : value;
}

export function allSkills(data: ResumeData) {
  const normalized = normalizeResumeData(data);
  return [...normalized.hardSkills, ...normalized.softSkills, ...normalized.languages].filter(Boolean);
}

function isLanguageSkill(value: string) {
  return /\b(chinese|english|malay|mandarin|cantonese|bahasa|fluent|proficient|native|bilingual)\b/i.test(value);
}

function splitEducationDetails(value: string) {
  return value.replace(/\.\s+(Relevant coursework:)/i, ".\n$1");
}

function normalizeResumeItems(value: unknown, idPrefix: string): ResumeItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((item, index) => ({
    id: stringValue(item.id) || `${idPrefix}-${index + 1}`,
    organization: stringValue(item.organization),
    role: stringValue(item.role),
    location: stringValue(item.location),
    start: stringValue(item.start),
    end: stringValue(item.end),
    keywords: stringValue(item.keywords),
    impact: stringValue(item.impact),
    originalDescription: stringValue(item.originalDescription),
    bullets: stringList(item.bullets, false),
  }));
}

function normalizeEducationItems(value: unknown): EducationItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((item, index) => {
    const details = Array.isArray(item.details) ? stringList(item.details).join("\n") : stringValue(item.details);
    const start = stringValue(item.start);
    const end = stringValue(item.end);
    return {
      id: stringValue(item.id) || `edu-${index + 1}`,
      school: stringValue(item.school),
      degree: stringValue(item.degree),
      location: stringValue(item.location),
      start: start === "YYYY" ? "MMM YYYY" : start,
      end: end === "YYYY" ? "MMM YYYY" : end,
      details: splitEducationDetails(details),
    };
  });
}

function stringList(value: unknown, trim = true) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => (trim ? item.trim() : item))
    .filter((item) => (trim ? item.length > 0 : true));
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
