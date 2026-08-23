import { describe, expect, it } from "vitest";

import {
  FakeBrowserSource,
  FakeTailoringAgent,
  type BrowserSource,
  type TailoringAgent,
} from "../../src/lib/crm/adapters";

describe("adapter contracts", () => {
  it("FakeBrowserSource satisfies the BrowserSource contract", () => {
    const source: BrowserSource = new FakeBrowserSource();
    const summaries = source.fetchJobSummaries({ keyword: "account manager", location: "Singapore" });
    expect(summaries).toHaveLength(1);
    expect(summaries[0].title).toBe("Senior Account Manager");
    expect(summaries[0].company).toBe("Acme Pte Ltd");
    expect(summaries[0].linkedInJobId).toBeTruthy();
    expect(summaries[0].url).toMatch(/^https:\/\/www\.linkedin\.com\/jobs\/view\//);
    // Deterministic: a fresh instance yields the identical canned summary.
    expect(new FakeBrowserSource().fetchJobSummaries({ keyword: "account manager", location: "Singapore" })).toEqual(
      summaries,
    );
  });

  it("FakeBrowserSource returns no summaries once exhausted", () => {
    const source = new FakeBrowserSource();
    expect(source.fetchJobSummaries({ keyword: "k", location: "l" })).toHaveLength(1);
    expect(source.fetchJobSummaries({ keyword: "k", location: "l" })).toEqual([]);
  });

  it("FakeTailoringAgent satisfies the TailoringAgent contract with schema-valid deterministic output", async () => {
    const agent: TailoringAgent = new FakeTailoringAgent();
    const profile = profileSnapshot();
    const request = { profile, jobDescriptionText: "JD about CRM dashboards and renewals" };
    const first = await agent.generateApplicationResume(request);
    const second = await agent.generateApplicationResume(request);
    expect(first).toEqual(second);
    expect(first.generatedBy).toBe("fake-tailoring-agent");
    // Schema-valid ResumeData-like shape.
    expect(first.resumeData.contact.fullName.length).toBeGreaterThan(0);
    expect(Array.isArray(first.resumeData.experience)).toBe(true);
    for (const item of first.resumeData.experience) {
      expect(item.bullets.every((b) => typeof b === "string")).toBe(true);
    }
    // Evidence-bound: JD keywords surface in the tailored summary (case-insensitive).
    expect(first.resumeData.summary.toLowerCase()).toContain("crm");
    // Immutable facts preserved: identity, employers, dates.
    expect(first.resumeData.experience[0].organization).toBe(profile.experience[0].organization);
    expect(first.resumeData.experience[0].start).toBe(profile.experience[0].start);
    expect(first.resumeData.contact).toEqual(profile.contact);
  });
});

function profileSnapshot() {
  return {
    contact: {
      fullName: "Jamie Tan",
      headline: "Account Manager",
      location: "Singapore",
      email: "jamie@example.com",
      phone: "+65 5555 0100",
      links: "linkedin.com/in/jamie",
    },
    summary: "Account manager with renewal experience.",
    hardSkills: ["Salesforce"],
    softSkills: ["Negotiation"],
    languages: ["English"],
    experience: [
      {
        id: "exp-1",
        organization: "Acme",
        role: "Account Manager",
        location: "Singapore",
        start: "2021",
        end: "Present",
        keywords: "renewals",
        impact: "Retained key accounts",
        originalDescription: "Managed book",
        bullets: ["Grew retention 12%"],
      },
    ],
    projects: [],
    education: [],
  };
}
