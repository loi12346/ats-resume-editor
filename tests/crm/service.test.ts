import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CrmService } from "../../src/lib/crm/service";
import {
  FakeBrowserSource,
  FakeTailoringAgent,
  type BrowserSource,
  type TailoringAgent,
} from "../../src/lib/crm/adapters";

function makeService(overrides?: { browserSource?: BrowserSource; tailoringAgent?: TailoringAgent }) {
  const dataDir = mkdtempSync(join(tmpdir(), "crm-service-test-"));
  const service = new CrmService({
    dataDir,
    browserSource: overrides?.browserSource ?? new FakeBrowserSource(),
    tailoringAgent: overrides?.tailoringAgent ?? new FakeTailoringAgent(),
    fontsDir: join(process.cwd(), "public"),
  });
  return { dataDir, service };
}

let cleanupDirs: string[] = [];
let activeServices: CrmService[] = [];

beforeEach(() => {
  cleanupDirs = [];
  activeServices = [];
});

afterEach(() => {
  for (const service of activeServices) service.close();
  for (const dir of cleanupDirs) rmSync(dir, { recursive: true, force: true });
});

describe("CrmService tracer journey", () => {
  it("starts empty, refills one scored job, and dedups on second refill", () => {
    const { dataDir, service } = makeService();
    cleanupDirs.push(dataDir);
    activeServices.push(service);

    expect(service.listJobs()).toEqual([]);

    const target = service.getSearchTarget();
    expect(target.keyword).toBe("account manager");

    const first = service.refill();
    expect(first.created).toBe(1);
    const jobs = service.listJobs();
    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    expect(job.stage).toBe("New");
    expect(job.scoreTotal).toBeGreaterThanOrEqual(0);
    expect(job.scoreTotal).toBeLessThanOrEqual(100);
    expect(job.scoreComponents).toHaveLength(4);

    const second = service.refill();
    expect(second.created).toBe(0);
    expect(second.updated).toBe(0);
    expect(second.exhausted).toBe(true);
    expect(service.listJobs()).toHaveLength(1);

    // Duplicate discovery via a different tracking URL updates metadata,
    // never creates a second row.
    const repeatingSource: BrowserSource = {
      fetchJobSummaries() {
        return [
          {
            linkedInJobId: null,
            url: "https://www.linkedin.com/jobs/view/4192837465?tracking=abc",
            title: "Senior Account Manager (Enterprise)",
            company: "Acme Pte Ltd",
            location: "Singapore",
            postedAt: "2026-08-20T00:00:00.000Z",
          },
        ];
      },
    };
    const dedupService = new CrmService({
      dataDir,
      browserSource: repeatingSource,
      tailoringAgent: new FakeTailoringAgent(),
      fontsDir: join(process.cwd(), "public"),
    });
    activeServices.push(dedupService);
    const third = dedupService.refill();
    expect(third.created).toBe(0);
    expect(third.updated).toBe(1);
    expect(dedupService.listJobs()).toHaveLength(1);
    expect(dedupService.listJobs()[0].title).toBe("Senior Account Manager (Enterprise)");
    // Score survives duplicate discovery untouched.
    expect(dedupService.listJobs()[0].scoreTotal).toBe(job.scoreTotal);
  });

  it("markInterested persists Application Resume, renders a real PDF artifact, then reaches Ready", async () => {
    const { dataDir, service } = makeService();
    cleanupDirs.push(dataDir);
    activeServices.push(service);

    service.refill();
    const jobId = service.listJobs()[0].id;

    const readyJob = await service.markInterested(jobId);
    expect(readyJob.stage).toBe("Ready");

    const detail = service.getJobDetail(jobId)!;
    expect(detail.applicationResume).not.toBeNull();
    expect(detail.applicationResume!.generatedBy).toBe("fake-tailoring-agent");
    expect(detail.artifact).not.toBeNull();
    expect(detail.artifact!.byteSize).toBeGreaterThan(1000);
    // Real PDF magic bytes on disk in the application-managed directory.
    const { bytes } = await service.readArtifactBytes(jobId);
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("%PDF");
    expect(readdirSync(join(dataDir, "artifacts"))).toContain(`job-${jobId}-resume.pdf`);
  });

  it("leaves the job Interested (never Ready) when PDF rendering fails", async () => {
    const failingAgent: TailoringAgent = {
      async generateApplicationResume() {
        throw new Error("tailoring down");
      },
    };
    const { dataDir, service } = makeService({ tailoringAgent: failingAgent });
    cleanupDirs.push(dataDir);
    activeServices.push(service);

    service.refill();
    const jobId = service.listJobs()[0].id;
    await expect(service.markInterested(jobId)).rejects.toThrow("tailoring down");
    expect(service.getJobDetail(jobId)!.job.stage).toBe("Interested");
    expect(service.getJobDetail(jobId)!.artifact).toBeNull();

    // Recovery: once the agent works again the flow completes to Ready.
    const recovering = new CrmService({
      dataDir,
      browserSource: new FakeBrowserSource(),
      tailoringAgent: new FakeTailoringAgent(),
      fontsDir: join(process.cwd(), "public"),
    });
    activeServices.push(recovering);
    const readyJob = await recovering.markInterested(jobId);
    expect(readyJob.stage).toBe("Ready");
  });
});
