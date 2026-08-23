import { mkdirSync } from "node:fs";
import { writeFile, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import {
  ensureDefaultSearchTarget,
  findJobByIdentity,
  getApplicationResumeForJob,
  getArtifactForJob,
  getJob,
  listJobs,
  markSearchTargetRan,
  openCrmDb,
  recordApplied,
  saveArtifact,
  saveApplicationResume,
  setJobStage,
  upsertJobFromRefill,
  type CrmDatabase,
} from "./db";
import type { BrowserSource, TailoringAgent } from "./adapters";
import { loadNodePdfFonts } from "../resumePdfNode";
import { generateResumePdf } from "../resumePdfEngine";
import type { Artifact, Job, ResumeDataLike, SearchTarget } from "./types";

const DEFAULT_SEED_TARGET = {
  keyword: "account manager",
  location: "Singapore",
  profileHint: "Account Management",
};

/**
 * Deterministic default CV profile used as the tailoring input until Ticket 07
 * introduces maintained CV Profiles.
 */
function defaultProfileSnapshot(): ResumeDataLike {
  return {
    contact: {
      fullName: "Jamie Tan",
      headline: "Account Manager",
      location: "Singapore",
      email: "jamie.tan@example.com",
      phone: "+65 5555 0100",
      links: "linkedin.com/in/jamie-tan",
    },
    summary: "Account manager with six years of renewals and upsell experience.",
    hardSkills: ["Salesforce", "Pipeline forecasting", "Excel"],
    softSkills: ["Negotiation", "Stakeholder management"],
    languages: ["English", "Mandarin"],
    experience: [
      {
        id: "exp-1",
        organization: "BrightOps Pte Ltd",
        role: "Account Manager",
        location: "Singapore",
        start: "2021",
        end: "Present",
        keywords: "renewals, upsell, retention",
        impact: "Retained SGD 2.1M annual book",
        originalDescription:
          "Owned a portfolio of 30 SMB accounts across renewals, upsell, and escalation handling.",
        bullets: [
          "Renewed 96% of a 30-account portfolio worth SGD 2.1M annually",
          "Grew upsell revenue 18% year over year through quarterly business reviews",
          "Cut average escalation resolution time from 9 days to 4 days",
        ],
      },
      {
        id: "exp-2",
        organization: "Nimbus Software",
        role: "Associate Account Manager",
        location: "Singapore",
        start: "2019",
        end: "2021",
        keywords: "onboarding, support",
        impact: "Onboarded 45 accounts",
        originalDescription:
          "Supported mid-market customers from onboarding through first renewal.",
        bullets: [
          "Onboarded 45 new accounts with 100% first-renewal retention",
          "Built the renewal playbook adopted by the wider team",
        ],
      },
    ],
    projects: [],
    education: [
      {
        id: "edu-1",
        school: "National University of Singapore",
        degree: "BSc Business Administration",
        location: "Singapore",
        start: "2015",
        end: "2019",
        details: "Second Upper Honours",
      },
    ],
  };
}

/**
 * Application service for the CRM tracer. Owns orchestration (refill →
 * Interested → PDF render → Ready → Applied) so HTTP handlers stay thin and
 * later tickets reuse the same flows without HTTP.
 */
export class CrmService {
  readonly db: CrmDatabase;
  private artifactsDir: string;
  private fontsDir?: string;
  private browserSource: BrowserSource;
  private tailoringAgent: TailoringAgent;

  constructor(options: {
    dataDir: string;
    artifactsDir?: string;
    fontsDir?: string;
    browserSource: BrowserSource;
    tailoringAgent: TailoringAgent;
  }) {
    this.db = openCrmDb(options.dataDir);
    this.artifactsDir = options.artifactsDir ?? join(options.dataDir, "artifacts");
    this.fontsDir = options.fontsDir;
    this.browserSource = options.browserSource;
    this.tailoringAgent = options.tailoringAgent;
    mkdirSync(this.artifactsDir, { recursive: true });
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // Already closed.
    }
  }

  // -- Search target -----------------------------------------------------------

  getSearchTarget(): SearchTarget {
    return ensureDefaultSearchTarget(this.db, DEFAULT_SEED_TARGET);
  }

  // -- Refill ------------------------------------------------------------------

  /**
   * Explicit user action only. Requests summaries from the Browser Source
   * adapter and upserts them; dedup happens in the repository. Returns
   * per-item results for UI feedback.
   */
  refill(): { fetched: number; created: number; updated: number; exhausted: boolean } {
    const target = this.getSearchTarget();
    if (!target.enabled) throw new Error("Search target is disabled");
    const summaries = this.browserSource.fetchJobSummaries({
      keyword: target.keyword,
      location: target.location,
    });
    let created = 0;
    let updated = 0;
    for (const summary of summaries) {
      const knownBefore =
        findJobByIdentity(this.db, summary.linkedInJobId, canonicalUrlOf(summary.url)) !== null;
      upsertJobFromRefill(this.db, summary, target.id);
      if (knownBefore) updated += 1;
      else created += 1;
    }
    markSearchTargetRan(this.db, target.id);
    return { fetched: summaries.length, created, updated, exhausted: summaries.length === 0 };
  }

  // -- Jobs --------------------------------------------------------------------

  listJobs(): Job[] {
    return listJobs(this.db);
  }

  getJobDetail(id: number): {
    job: Job;
    applicationResume: ReturnType<typeof getApplicationResumeForJob>;
    artifact: Artifact | null;
  } | null {
    const job = getJob(this.db, id);
    if (!job) return null;
    return {
      job,
      applicationResume: getApplicationResumeForJob(this.db, id),
      artifact: getArtifactForJob(this.db, id),
    };
  }

  /**
   * Explicit user decision: Interested runs the fake JD fetch + fake
   * Tailoring Agent, persists an Application Resume, renders a REAL PDF via
   * the Headless Resume Engine into the artifacts directory, records the
   * artifact reference, and only then moves the Job to Ready. Rendering
   * failure leaves the Job Interested with no Ready transition and no artifact.
   */
  async markInterested(jobId: number): Promise<Job> {
    const job = getJob(this.db, jobId);
    if (!job) throw new Error(`Unknown job ${jobId}`);

    setJobStage(this.db, jobId, "Interested");

    // Fake JD fetch — Ticket 04 replaces this with a real lazy JD scrape task.
    const jdText = fakeJdFor(job);

    // Fake Tailoring Agent — Ticket 08 replaces this with real OpenCode.
    const result = await this.tailoringAgent.generateApplicationResume({
      profile: defaultProfileSnapshot(),
      jobDescriptionText: jdText,
    });
    saveApplicationResume(this.db, jobId, result.resumeData, result.generatedBy);

    // REAL headless render — Ready only after this succeeds.
    const fonts = await loadNodePdfFonts(this.fontsDir);
    const { pdf } = await generateResumePdf({ data: result.resumeData, fonts });
    const fileName = `job-${jobId}-resume.pdf`;
    const filePath = join(this.artifactsDir, fileName);
    await writeFile(filePath, pdf);
    saveArtifact(this.db, jobId, filePath, fileName, pdf.byteLength);

    return setJobStage(this.db, jobId, "Ready");
  }

  /** Reads back stored PDF bytes for download; throws when missing on disk. */
  async readArtifactBytes(jobId: number): Promise<{ bytes: Buffer; artifact: Artifact }> {
    const artifact = getArtifactForJob(this.db, jobId);
    if (!artifact) throw new Error(`No artifact for job ${jobId}`);
    await stat(artifact.filePath);
    const bytes = await readFile(artifact.filePath);
    return { bytes, artifact };
  }

  /** Explicit user action recording Applied with its timestamp. */
  markApplied(jobId: number): Job {
    return recordApplied(this.db, jobId, new Date().toISOString());
  }
}

/**
 * Stand-in for the lazy JD Scrape Task: deterministic cached JD text per job,
 * no network.
 */
function fakeJdFor(job: Job): string {
  return [
    `About the role`,
    `We are looking for a ${job.title} to join our ${job.location} team.`,
    `Responsibilities include owning CRM dashboards, driving renewals and upsell across the account book, and partnering with sales operations on pipeline forecasting.`,
    `Requirements: 4+ years account management experience, strong stakeholder management, proven negotiation skills, and fluency with Salesforce reporting.`,
  ].join("\n");
}

function canonicalUrlOf(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    parsed.search = "";
    parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}
