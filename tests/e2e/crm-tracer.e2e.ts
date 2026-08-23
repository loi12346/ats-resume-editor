import { spawn, execSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

/**
 * Browser-level acceptance tracer for Ticket 02.
 *
 * Drives the REAL Next.js UI over HTTP against a TEMPORARY SQLite database
 * and temp artifact dir (env: CRM_DATA_DIR / CRM_ARTIFACTS_DIR), with fake
 * external adapters and the REAL headless PDF engine in the loop. Fully
 * offline. Asserts only external behavior: visible queue contents, persisted
 * stage transitions, download availability, restart survival.
 */

const PORT = 3177;
const BASE = `http://127.0.0.1:${PORT}`;
const WORKTREE = join(__dirname, "..", "..");

let dataDir: string;
let artifactsDir: string;
let server: ChildProcess | null = null;

function envFor(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PORT: String(PORT),
    CRM_DATA_DIR: dataDir,
    CRM_ARTIFACTS_DIR: artifactsDir,
    // Keep dev-server telemetry/noise out of test output.
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

async function startServer(): Promise<void> {
  server = spawn("npx", ["next", "dev"], {
    cwd: WORKTREE,
    env: envFor(),
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      const [jobs] = await Promise.all([
        fetch(`${BASE}/api/crm/jobs`),
        // Warm the `/` compile so first UI paint is fast and deterministic.
        fetch(`${BASE}/`),
      ]);
      if (jobs.ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Dev server did not become ready on ${BASE}`);
}

function stopServer(): void {
  if (!server || server.pid === undefined) return;
  try {
    if (process.platform === "win32") {
      execSync(`taskkill /pid ${server.pid} /T /F`);
    } else {
      // Spawned detached: it leads its own process group.
      process.kill(-server.pid, "SIGTERM");
    }
  } catch {
    // Already gone.
  }
  // Wait for the port to actually close so restart tests are reliable.
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      execSync(`lsof -ti :${PORT}`, { stdio: "ignore" });
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    } catch {
      break; // lsof found nothing -> port free
    }
  }
  server = null;
}

function dbPath(): string {
  return join(dataDir, "crm.sqlite3");
}

test.beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "crm-e2e-data-"));
  artifactsDir = mkdtempSync(join(tmpdir(), "crm-e2e-artifacts-"));
});

test.afterEach(() => {
  stopServer();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(artifactsDir, { recursive: true, force: true });
});

test("full CRM tracer: refill → score review → Interested → Ready with real PDF → Applied → restart preserves everything", async ({
  page,
}) => {
  await startServer();

  await test.step("a fresh database is empty and the sole source of job state", async () => {
    await page.goto(BASE);
    await expect(page.getByTestId("jobs-table")).toContainText("No jobs yet");
  });

  let jobId: number;
  await test.step("manual Refill requests one deterministic fake job", async () => {
    await expect(page.getByTestId("target-keyword")).toHaveText("account manager");
    await page.getByTestId("refill-button").click();
    await expect(page.getByTestId("refill-status")).toContainText(/Fetched 1 job/);
    await expect(page.locator("tbody tr").first()).not.toContainText("No jobs yet");
  });

  await test.step("the Job shows the agreed score with visible component reasons", async () => {
    const scoreCell = page.locator('[data-testid^="job-score-"]').first();
    await expect(scoreCell).toBeVisible();
    const scoreText = await scoreCell.textContent();
    expect(scoreText).toBeTruthy();
    jobId = Number((await scoreCell.getAttribute("data-testid"))!.replace("job-score-", ""));
    const totalScore = Number(scoreText!.match(/\d+/)?.[0]);
    expect(totalScore).toBeGreaterThanOrEqual(0);
    expect(totalScore).toBeLessThanOrEqual(100);
    const breakdown = scoreCell.getByTestId("score-breakdown");
    await expect(breakdown).toContainText("Title fit:");
    await expect(breakdown).toContainText("Location fit:");
    await expect(breakdown).toContainText("Seniority fit:");
    await expect(breakdown).toContainText("Recency:");
    await expect(page.getByTestId(`job-stage-${jobId}`)).toHaveText(/^New/);
  });

  await test.step("opening the source URL does not change application state", async () => {
    const openLink = page.getByTestId(`job-open-url-${jobId}`);
    await expect(openLink).toHaveAttribute("href", /linkedin\.com\/jobs\/view\/4192837465/);
    await expect(openLink).toHaveAttribute("target", "_blank");
    await expect(openLink).toHaveAttribute("rel", /noopener/);
    // Do NOT navigate away; assert the status-neutral affordance exists, then
    // reload the app state to confirm viewing/refill actions changed nothing.
    await page.reload();
    await expect(page.getByTestId(`job-stage-${jobId}`)).toHaveText(/^New/);
  });

  await test.step("Interested runs the fake JD/Tailoring path and persists an Application Resume", async () => {
    await page.getByTestId(`job-interested-${jobId}`).click();
    await expect(page.getByTestId(`job-stage-${jobId}`)).toContainText("Ready", {
      timeout: 60_000,
    });
    await page
      .getByTestId(`job-row-${jobId}`)
      .getByRole("button", { name: "Senior Account Manager" })
      .click();
    await expect(page.getByTestId("detail-resume-name")).toHaveText("Jamie Tan");
    await expect(page.getByTestId("job-detail")).toContainText("fake-tailoring-agent");
    await expect(page.getByTestId("job-detail")).toContainText("Application Resume");
  });

  await test.step("the real engine produced a downloadable local PDF artifact", async () => {
    const pdfResponse = await page.request.get(`${BASE}/api/crm/jobs/${jobId}/artifact`);
    expect(pdfResponse.status()).toBe(200);
    expect(pdfResponse.headers()["content-type"]).toBe("application/pdf");
    const body = await pdfResponse.body();
    expect(body.length).toBeGreaterThan(1000);
    expect(body.subarray(0, 4).toString("latin1")).toBe("%PDF");
    // The UI offers the artifact too.
    await expect(page.getByTestId(`job-pdf-${jobId}`)).toHaveAttribute(
      "href",
      `/api/crm/jobs/${jobId}/artifact`,
    );
  });

  await test.step("explicit action records Applied with a timestamp", async () => {
    await page.getByTestId(`job-applied-${jobId}`).click();
    await expect(page.getByTestId(`job-stage-${jobId}`)).toContainText("Applied");
    await expect(page.getByTestId(`job-applied-at-${jobId}`)).toBeVisible();
    const appliedAt = await page.getByTestId(`job-applied-at-${jobId}`).textContent();
    expect(appliedAt).toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/);
  });

  await test.step("refreshing preserves everything", async () => {
    await page.reload();
    await expect(page.getByTestId(`job-stage-${jobId}`)).toContainText("Applied");
    await expect(page.locator('[data-testid^="job-score-"]').first()).toContainText("Title fit:");
    // The artifact stays reachable from the detail panel after Applied (the
    // row-level PDF link is a Ready-only affordance).
    await page
      .getByTestId(`job-row-${jobId}`)
      .getByRole("button", { name: "Senior Account Manager" })
      .click();
    await expect(page.getByTestId("detail-artifact")).toBeVisible();
  });

  await test.step("restarting the whole application process preserves Job, score, resume, artifact, and Applied state", async () => {
    stopServer();

    // The SQLite file and the artifact file exist on disk between runs.
    const dbHeader = readFileSync(dbPath()).subarray(0, 16).toString("latin1");
    expect(dbHeader).toMatch(/^SQLite format 3/);

    await startServer();
    await page.goto(BASE);

    await expect(page.getByTestId(`job-stage-${jobId}`)).toContainText("Applied");
    const restoredScore = page.locator(`[data-testid="job-score-${jobId}"]`);
    await expect(restoredScore).toContainText("Title fit:");
    await expect(restoredScore).toContainText("Recency:");

    await page
      .getByTestId(`job-row-${jobId}`)
      .getByRole("button", { name: "Senior Account Manager" })
      .click();
    await expect(page.getByTestId("detail-resume-name")).toHaveText("Jamie Tan");
    await expect(page.getByTestId("detail-artifact")).toContainText("job-");

    const pdfAfterRestart = await page.request.get(`${BASE}/api/crm/jobs/${jobId}/artifact`);
    expect(pdfAfterRestart.status()).toBe(200);
    const afterBytes = await pdfAfterRestart.body();
    expect(afterBytes.subarray(0, 4).toString("latin1")).toBe("%PDF");
  });
});
