import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  closeCrmDb,
  createSearchTarget,
  findJobByIdentity,
  getArtifactForJob,
  getApplicationResumeForJob,
  getJob,
  listJobs,
  openCrmDb,
  recordApplied,
  saveArtifact,
  saveApplicationResume,
  setJobStage,
  upsertJobFromRefill,
  type CrmDatabase,
} from "../../src/lib/crm/db";
import type { JobSummaryInput } from "../../src/lib/crm/types";

const summary = (overrides: Partial<JobSummaryInput> = {}): JobSummaryInput => ({
  linkedInJobId: "li-123",
  url: "https://www.linkedin.com/jobs/view/4192837465",
  title: "Senior Account Manager",
  company: "Acme Pte Ltd",
  location: "Singapore",
  postedAt: "2026-08-20T00:00:00.000Z",
  ...overrides,
});

let db: CrmDatabase;
let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "crm-db-test-"));
  db = openCrmDb(dataDir);
});

afterEach(() => {
  closeCrmDb(db);
  rmSync(dataDir, { recursive: true, force: true });
});

describe("migrations", () => {
  it("creates an EMPTY database: no jobs, no targets, no resumes, no artifacts", () => {
    expect(listJobs(db)).toEqual([]);
    expect(listJobs(db, { stage: undefined })).toEqual([]);
    expect(getApplicationResumeForJob(db, 1)).toBeNull();
    expect(getArtifactForJob(db, 1)).toBeNull();
  });
});

describe("search targets", () => {
  it("creates a target with defaults", () => {
    const target = createSearchTarget(db, {
      keyword: "account manager",
      location: "Singapore",
      profileHint: "Account Management",
    });
    expect(target.id).toBeGreaterThan(0);
    expect(target.enabled).toBe(true);
    expect(target.lastRunAt).toBeNull();
  });
});

describe("upsertJobFromRefill", () => {
  let targetId: number;
  beforeEach(() => {
    targetId = createSearchTarget(db, {
      keyword: "account manager",
      location: "Singapore",
      profileHint: "Account Management",
    }).id;
  });

  it("inserts a new Job in stage New with a persisted score breakdown", () => {
    const job = upsertJobFromRefill(db, summary(), targetId);
    expect(job.id).toBeGreaterThan(0);
    expect(job.stage).toBe("New");
    expect(job.scoreTotal).toBeGreaterThanOrEqual(0);
    expect(job.scoreTotal).toBeLessThanOrEqual(100);
    expect(job.scoreComponents).toHaveLength(4);
    for (const component of job.scoreComponents) {
      expect(component.reason.length).toBeGreaterThan(0);
    }
  });

  it("deduplicates by LinkedIn job id: second refill updates metadata, not a new row", () => {
    const first = upsertJobFromRefill(db, summary({ title: "Senior Account Manager" }), targetId);
    const second = upsertJobFromRefill(db, summary({ title: "Senior Account Manager (Remote)" }), targetId);
    expect(second.id).toBe(first.id);
    expect(second.title).toBe("Senior Account Manager (Remote)");
    expect(listJobs(db)).toHaveLength(1);
  });

  it("deduplicates by canonical URL when the LinkedIn id is missing or different", () => {
    const first = upsertJobFromRefill(db, summary({ linkedInJobId: null }), targetId);
    const second = upsertJobFromRefill(
      db,
      summary({ linkedInJobId: "different-source-id" }),
      targetId,
    );
    expect(second.id).toBe(first.id);
    expect(listJobs(db)).toHaveLength(1);
  });

  it("preserves user decisions across duplicate discovery: re-refill does not reset stage", () => {
    const first = upsertJobFromRefill(db, summary(), targetId);
    setJobStage(db, first.id, "Interested");
    const again = upsertJobFromRefill(db, summary({ title: "Retitled" }), targetId);
    expect(again.stage).toBe("Interested");
  });
});

describe("stage transitions", () => {
  let targetId: number;
  beforeEach(() => {
    targetId = createSearchTarget(db, {
      keyword: "account manager",
      location: "Singapore",
      profileHint: "Account Management",
    }).id;
  });

  it("setJobStage persists the new stage and updatedAt", async () => {
    const job = upsertJobFromRefill(db, summary(), targetId);
    await new Promise((r) => setTimeout(r, 5));
    const updated = setJobStage(db, job.id, "Interested");
    expect(updated.stage).toBe("Interested");
    expect(Date.parse(updated.updatedAt)).toBeGreaterThan(Date.parse(job.updatedAt));
    expect(getJob(db, job.id)?.stage).toBe("Interested");
  });

  it("recordApplied sets stage Applied with an explicit timestamp", () => {
    const job = upsertJobFromRefill(db, summary(), targetId);
    const appliedAt = "2026-08-23T10:30:00.000Z";
    const updated = recordApplied(db, job.id, appliedAt);
    expect(updated.stage).toBe("Applied");
    expect(updated.appliedAt).toBe(appliedAt);
    expect(getJob(db, job.id)?.appliedAt).toBe(appliedAt);
  });
});

describe("application resumes and artifacts", () => {
  let targetId: number;
  let jobId: number;
  beforeEach(() => {
    targetId = createSearchTarget(db, {
      keyword: "account manager",
      location: "Singapore",
      profileHint: "",
    }).id;
    jobId = upsertJobFromRefill(db, summary(), targetId).id;
  });

  it("persists an Application Resume per job (latest wins)", () => {
    saveApplicationResume(db, jobId, resumeData("v1"), "fake-tailoring-agent");
    saveApplicationResume(db, jobId, resumeData("v2"), "fake-tailoring-agent");
    const stored = getApplicationResumeForJob(db, jobId);
    expect(stored).not.toBeNull();
    expect(stored!.resumeData.contact.fullName).toContain("v2");
    expect(stored!.generatedBy).toBe("fake-tailoring-agent");
  });

  it("stores an artifact reference whose file path exists on disk (latest wins)", () => {
    saveArtifact(db, jobId, "/tmp/does-not-matter/resume-v1.pdf", "resume-v1.pdf", 10);
    const v2Path = join(dataDir, "resume-v2.pdf");
    writeFileSync(v2Path, Buffer.from("%PDF-2"));
    saveArtifact(db, jobId, v2Path, "resume-v2.pdf", 20);
    const artifact = getArtifactForJob(db, jobId);
    expect(artifact).not.toBeNull();
    expect(artifact!.fileName).toBe("resume-v2.pdf");
    expect(statSync(artifact!.filePath).isFile()).toBe(true);
  });
});

function resumeData(tag: string) {
  return {
    contact: {
      fullName: `Test Person ${tag}`,
      headline: "Account Manager",
      location: "Singapore",
      email: "test@example.com",
      phone: "+65 5555 0100",
      links: "linkedin.com/in/test",
    },
    summary: "Summary",
    hardSkills: ["CRM"],
    softSkills: ["Communication"],
    languages: ["English"],
    experience: [
      {
        id: "exp-1",
        organization: "Acme",
        role: "AM",
        location: "Singapore",
        start: "2020",
        end: "Present",
        keywords: "crm",
        impact: "Grew book",
        originalDescription: "Did things",
        bullets: ["Bullet"],
      },
    ],
    projects: [],
    education: [],
  };
}

describe("restart preservation", () => {
  it("reopening the database preserves jobs, scores, resumes, artifacts, and applied state", () => {
    const targetId = createSearchTarget(db, {
      keyword: "account manager",
      location: "Singapore",
      profileHint: "",
    }).id;
    const job = upsertJobFromRefill(db, summary(), targetId);
    setJobStage(db, job.id, "Interested");
    saveApplicationResume(db, job.id, resumeData("restart"), "fake-tailoring-agent");
    const artifactPath = join(dataDir, "resume.pdf");
    writeFileSync(artifactPath, Buffer.from("%PDF-fake"));
    saveArtifact(db, job.id, artifactPath, "resume.pdf", 10);
    recordApplied(db, job.id, "2026-08-23T11:00:00.000Z");

    // Simulate an application restart: close every handle, reopen fresh.
    closeCrmDb(db);
    const reopened = openCrmDb(dataDir);
    try {
      const restored = getJob(reopened, job.id);
      expect(restored?.stage).toBe("Applied");
      expect(restored?.scoreTotal).toBe(job.scoreTotal);
      expect(restored?.appliedAt).toBe("2026-08-23T11:00:00.000Z");
      expect(getApplicationResumeForJob(reopened, job.id)?.resumeData.contact.fullName).toContain(
        "restart",
      );
      const artifact = getArtifactForJob(reopened, job.id);
      expect(readFileSync(artifact!.filePath, "utf8")).toBe("%PDF-fake");
      expect(findJobByIdentity(reopened, "li-123", summary().url)?.id).toBe(job.id);
    } finally {
      closeCrmDb(reopened);
    }
  });
});
