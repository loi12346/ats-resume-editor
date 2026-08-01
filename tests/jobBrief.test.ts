import { describe, expect, it } from "vitest";

import {
  analyzeJobKeywordCoverage,
  collectResumeVisibleText,
  extractJobKeywords,
  normalizeKeywordText,
} from "../src/lib/jobBrief";
import type { ResumeData } from "../src/lib/types";

function resumeData(overrides: Partial<ResumeData> = {}): ResumeData {
  return {
    contact: {
      fullName: "Grace Hopper",
      headline: "Platform Engineer",
      location: "New York",
      email: "grace@example.com",
      phone: "",
      links: "",
    },
    summary: "Designed reactive systems and reliable developer tooling.",
    hardSkills: ["typescript", "NoSQL"],
    softSkills: [],
    languages: ["English"],
    experience: [],
    projects: [],
    education: [],
    ...overrides,
  };
}

describe("job keyword extraction", () => {
  it("extracts useful normalized technology terms, ranks repeated terms, and respects the hard limit", () => {
    const jobDescription = [
      "Build React products with TypeScript, Node.js, CI/CD, SQL and stakeholder management.",
      "SQL and TypeScript are used daily. Experience with project management and AWS is preferred.",
      "Also: Python, Docker, Kubernetes, Terraform, PostgreSQL, GraphQL, Redis, GitHub, Jira, Scrum, Figma, Tableau, Salesforce, Azure, GCP.",
    ].join(" ");

    const keywords = extractJobKeywords(jobDescription, 100);

    expect(keywords.length).toBeLessThanOrEqual(20);
    expect(keywords).toEqual(expect.arrayContaining(["SQL", "TypeScript", "React", "Node.js", "CI/CD"]));
    expect(keywords.indexOf("SQL")).toBeLessThan(keywords.indexOf("React"));
    expect(new Set(keywords).size).toBe(keywords.length);
  });

  it("uses punctuation-insensitive, whole-term matching rather than substrings", () => {
    const data = resumeData();
    const coverage = analyzeJobKeywordCoverage("React TypeScript SQL SQL", data);

    expect(coverage.matched).toContain("TypeScript");
    expect(coverage.missing).toEqual(expect.arrayContaining(["React", "SQL"]));
    expect(coverage.matched).not.toContain("React");
    expect(coverage.matched).not.toContain("SQL");
  });

  it("excludes editor-only source notes and keywords from the matching corpus", () => {
    const data = resumeData({
      experience: [
        {
          id: "exp-1",
          organization: "Compiler Co",
          role: "Engineer",
          location: "Remote",
          start: "2024",
          end: "Present",
          impact: "",
          bullets: ["Improved release reliability"],
          keywords: "Kubernetes",
          originalDescription: "Used Salesforce for every customer",
        },
      ],
    });

    const visible = normalizeKeywordText(collectResumeVisibleText(data));
    expect(visible).not.toContain("kubernetes");
    expect(visible).not.toContain("salesforce");
    expect(analyzeJobKeywordCoverage("Kubernetes Salesforce", data).missing).toEqual(
      expect.arrayContaining(["Kubernetes", "Salesforce"]),
    );
  });
});
