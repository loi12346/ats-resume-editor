import type { JobSummaryInput, ResumeDataLike } from "./types";

/**
 * Contract for the browser-crawling source (Ticket 03 replaces the fake with
 * a real dedicated-Chrome implementation satisfying the same interface).
 */
export interface BrowserSource {
  /** Returns job summaries discovered for this target; empty when exhausted. */
  fetchJobSummaries(target: { keyword: string; location: string }): JobSummaryInput[];
}

/** Immutable CV profile snapshot handed to the tailoring agent. */
export type ProfileSnapshot = ResumeDataLike;

export type TailoringRequest = {
  profile: ProfileSnapshot;
  jobDescriptionText: string;
};

export type TailoringResult = {
  resumeData: ResumeDataLike;
  generatedBy: string;
};

/**
 * Contract for the tailoring agent (Ticket 08 replaces the fake with a real
 * OpenCode-backed implementation with schema-validated structured output).
 */
export interface TailoringAgent {
  generateApplicationResume(request: TailoringRequest): Promise<TailoringResult>;
}

/**
 * Deterministic fake source. Every refill request returns exactly one canned
 * LinkedIn job summary until exhausted — no network, fully offline.
 */
export class FakeBrowserSource implements BrowserSource {
  private remaining = 1;

  fetchJobSummaries(_target: { keyword: string; location: string }): JobSummaryInput[] {
    if (this.remaining <= 0) return [];
    this.remaining -= 1;
    return [
      {
        linkedInJobId: "4192837465",
        url: "https://www.linkedin.com/jobs/view/4192837465",
        title: "Senior Account Manager",
        company: "Acme Pte Ltd",
        location: "Singapore",
        postedAt: "2026-08-20T00:00:00.000Z",
      },
    ];
  }
}

const JD_KEYWORD_STOPWORDS = new Set([
  "about","the","and","for","with","you","your","will","our","are","from","that","this","have",
  "who","all","any","can","has","was","not","but","its","their","they","them","into","across",
  "years","year","plus","role","team","work","working","join","us","we","in","on","to","of","a",
  "an","as","at","by","or","be","is","it","other","others","strong","proven","ability",
]);

function extractJdKeywords(jobDescriptionText: string, limit = 6): string[] {
  const counts = new Map<string, number>();
  for (const raw of jobDescriptionText.toLowerCase().split(/[^a-z0-9+#.-]+/)) {
    const token = raw.replace(/^[.-]+|[.-]+$/g, "");
    if (token.length < 3 || JD_KEYWORD_STOPWORDS.has(token) || /^\d+$/.test(token)) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([token]) => token);
}

/**
 * Deterministic fake agent. Derives a schema-valid ResumeData strictly from
 * the immutable profile snapshot plus evidence-bound JD keywords — no LLM,
 * no network. Identical requests always produce identical results.
 */
export class FakeTailoringAgent implements TailoringAgent {
  async generateApplicationResume(request: TailoringRequest): Promise<TailoringResult> {
    const keywords = extractJdKeywords(request.jobDescriptionText);
    const focusPhrase =
      keywords.length > 0 ? ` Tailored emphasis: ${keywords.join(", ")}.` : "";
    const resumeData: ResumeDataLike = {
      contact: { ...request.profile.contact },
      summary: `${request.profile.summary} Applying as ${request.profile.contact.headline}${focusPhrase}`,
      hardSkills: [...request.profile.hardSkills],
      softSkills: [...request.profile.softSkills],
      languages: [...request.profile.languages],
      experience: request.profile.experience.map((item) => ({
        ...item,
        bullets: [...item.bullets],
      })),
      projects: request.profile.projects.map((item) => ({
        ...item,
        bullets: [...item.bullets],
      })),
      education: request.profile.education.map((item) => ({ ...item })),
    };
    return { resumeData, generatedBy: "fake-tailoring-agent" };
  }
}
