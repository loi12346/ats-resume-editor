import { join } from "node:path";

import BetterSqlite3, { Database } from "better-sqlite3";

import type {
  Artifact,
  Job,
  JobStage,
  JobSummaryInput,
  ResumeDataLike,
  ScoreComponent,
  SearchTarget,
} from "./types";
import { scoreJobSummary } from "./priorityScore";

export type CrmDatabase = Database;

const JOB_STAGES: JobStage[] = [
  "New",
  "Interested",
  "Ready",
  "Applied",
  "Interview",
  "Rejected",
  "Offer",
  "Withdrawn",
  "Not Interested",
];

const MIGRATIONS: Array<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS search_targets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        keyword TEXT NOT NULL,
        location TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        profile_hint TEXT NOT NULL DEFAULT '',
        last_run_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        linkedin_job_id TEXT,
        canonical_url TEXT NOT NULL,
        title TEXT NOT NULL,
        company TEXT NOT NULL,
        location TEXT NOT NULL,
        posted_at TEXT,
        source_url TEXT NOT NULL,
        search_target_id INTEGER NOT NULL REFERENCES search_targets(id),
        stage TEXT NOT NULL DEFAULT 'New',
        score_total INTEGER NOT NULL,
        score_components TEXT NOT NULL,
        applied_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS jobs_linkedin_id_idx
        ON jobs (linkedin_job_id) WHERE linkedin_job_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS application_resumes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL UNIQUE REFERENCES jobs(id),
        resume_data TEXT NOT NULL,
        generated_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS artifacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL REFERENCES jobs(id),
        kind TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_name TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS artifacts_job_idx ON artifacts (job_id);
    `,
  },
];

/**
 * Opens (and migrates) the CRM SQLite database under `dataDir`.
 * Migrations are applied idempotently; a fresh directory yields an EMPTY
 * database — legacy batch data is never migrated.
 */
export function openCrmDb(dataDir: string): CrmDatabase {
  const db = new BetterSqlite3(join(dataDir, "crm.sqlite3"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  const applied = new Set(
    (db.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: number }>).map(
      (row) => row.version,
    ),
  );
  const recordAppliedVersion = db.prepare(
    "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      recordAppliedVersion.run(migration.version, new Date().toISOString());
    })();
  }
  return db;
}

export function closeCrmDb(db: CrmDatabase): void {
  db.close();
}

// ---------------------------------------------------------------------------
// Search targets
// ---------------------------------------------------------------------------

type SearchTargetRow = {
  id: number;
  keyword: string;
  location: string;
  enabled: number;
  profile_hint: string;
  last_run_at: string | null;
  created_at: string;
};

function mapTarget(row: SearchTargetRow): SearchTarget {
  return {
    id: row.id,
    keyword: row.keyword,
    location: row.location,
    enabled: row.enabled === 1,
    profileHint: row.profile_hint,
    lastRunAt: row.last_run_at,
    createdAt: row.created_at,
  };
}

/** Returns the first target, creating it on first call (Ticket 02 scope). */
export function ensureDefaultSearchTarget(
  db: CrmDatabase,
  seed: { keyword: string; location: string; profileHint: string },
): SearchTarget {
  const row = db.prepare("SELECT * FROM search_targets ORDER BY id LIMIT 1").get() as
    | SearchTargetRow
    | undefined;
  return row ? mapTarget(row) : createSearchTarget(db, seed);
}

export function createSearchTarget(
  db: CrmDatabase,
  input: { keyword: string; location: string; profileHint?: string; enabled?: boolean },
): SearchTarget {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      "INSERT INTO search_targets (keyword, location, enabled, profile_hint, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(input.keyword, input.location, input.enabled === false ? 0 : 1, input.profileHint ?? "", now);
  return mapTarget(
    db.prepare("SELECT * FROM search_targets WHERE id = ?").get(result.lastInsertRowid) as SearchTargetRow,
  );
}

export function markSearchTargetRan(db: CrmDatabase, id: number): void {
  db.prepare("UPDATE search_targets SET last_run_at = ? WHERE id = ?").run(new Date().toISOString(), id);
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

type JobRow = {
  id: number;
  linkedin_job_id: string | null;
  canonical_url: string;
  title: string;
  company: string;
  location: string;
  posted_at: string | null;
  source_url: string;
  search_target_id: number;
  stage: string;
  score_total: number;
  score_components: string;
  applied_at: string | null;
  created_at: string;
  updated_at: string;
};

function mapJob(row: JobRow): Job {
  return {
    id: row.id,
    linkedInJobId: row.linkedin_job_id,
    canonicalUrl: row.canonical_url,
    title: row.title,
    company: row.company,
    location: row.location,
    postedAt: row.posted_at,
    sourceUrl: row.source_url,
    searchTargetId: row.search_target_id,
    stage: row.stage as JobStage,
    scoreTotal: row.score_total,
    scoreComponents: JSON.parse(row.score_components) as ScoreComponent[],
    appliedAt: row.applied_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getJobRow(db: CrmDatabase, id: number): JobRow | undefined {
  return db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | undefined;
}

export function getJob(db: CrmDatabase, id: number): Job | null {
  const row = getJobRow(db, id);
  return row ? mapJob(row) : null;
}

export function listJobs(db: CrmDatabase, options: { order?: "score" | "created" } = {}): Job[] {
  const orderBy =
    options.order === "created" ? "created_at ASC" : "score_total DESC, created_at ASC";
  const rows = db.prepare(`SELECT * FROM jobs ORDER BY ${orderBy}`).all() as JobRow[];
  return rows.map(mapJob);
}

/**
 * Resolves a Job by external identity: LinkedIn job id primary, normalized
 * canonical URL fallback. Used for dedup on refill.
 */
export function findJobByIdentity(
  db: CrmDatabase,
  linkedInJobId: string | null,
  canonicalUrl: string,
): Job | null {
  if (linkedInJobId) {
    const byId = db
      .prepare("SELECT * FROM jobs WHERE linkedin_job_id = ?")
      .get(linkedInJobId) as JobRow | undefined;
    if (byId) return mapJob(byId);
  }
  const byUrl = db.prepare("SELECT * FROM jobs WHERE canonical_url = ?").get(canonicalUrl) as
    | JobRow
    | undefined;
  return byUrl ? mapJob(byUrl) : null;
}

/**
 * Strips volatile query/hash parts so the same posting reached via different
 * tracking URLs normalizes to one canonical identity.
 */
export function normalizeCanonicalUrl(url: string): string {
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

const UPDATE_JOB_METADATA_SQL = `
  UPDATE jobs
  SET title = ?, company = ?, location = ?, posted_at = ?, source_url = ?, updated_at = ?
  WHERE id = ?
`;

/**
 * Insert-or-update a Job from a refill summary. Deduplicates by LinkedIn job
 * id primary / canonical URL fallback; duplicates update source metadata only
 * and never reset user decisions or stage.
 */
export function upsertJobFromRefill(
  db: CrmDatabase,
  summary: JobSummaryInput,
  searchTargetId: number,
  options: { scoredNow?: string } = {},
): Job {
  const canonicalUrl = normalizeCanonicalUrl(summary.url);
  const existing = findJobByIdentity(db, summary.linkedInJobId, canonicalUrl);
  const now = new Date().toISOString();

  if (existing) {
    db.prepare(UPDATE_JOB_METADATA_SQL).run(
      summary.title,
      summary.company,
      summary.location,
      summary.postedAt,
      summary.url,
      now,
      existing.id,
    );
    markSearchTargetRan(db, searchTargetId);
    return mapJob(getJobRow(db, existing.id)!);
  }

  const target = db.prepare("SELECT * FROM search_targets WHERE id = ?").get(searchTargetId) as
    | SearchTargetRow
    | undefined;
  if (!target) throw new Error(`Unknown search target ${searchTargetId}`);

  const score = scoreJobSummary({
    title: summary.title,
    searchTargetKeyword: target.keyword,
    location: summary.location,
    searchTargetLocation: target.location,
    postedAt: summary.postedAt,
    now: options.scoredNow ?? now,
  });

  const result = db
    .prepare(
      `INSERT INTO jobs (
         linkedin_job_id, canonical_url, title, company, location, posted_at, source_url,
         search_target_id, stage, score_total, score_components, applied_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'New', ?, ?, NULL, ?, ?)`,
    )
    .run(
      summary.linkedInJobId,
      canonicalUrl,
      summary.title,
      summary.company,
      summary.location,
      summary.postedAt,
      summary.url,
      searchTargetId,
      score.total,
      JSON.stringify(score.components),
      now,
      now,
    );
  markSearchTargetRan(db, searchTargetId);
  return mapJob(getJobRow(db, result.lastInsertRowid as number)!);
}

export function setJobStage(db: CrmDatabase, id: number, stage: JobStage): Job {
  if (!JOB_STAGES.includes(stage)) throw new Error(`Invalid CRM stage "${stage}"`);
  db.prepare("UPDATE jobs SET stage = ?, updated_at = ? WHERE id = ?").run(
    stage,
    new Date().toISOString(),
    id,
  );
  const row = getJobRow(db, id);
  if (!row) throw new Error(`Unknown job ${id}`);
  return mapJob(row);
}

/** Explicit user action: records Applied with the given timestamp. */
export function recordApplied(db: CrmDatabase, id: number, appliedAtIso: string): Job {
  db.prepare("UPDATE jobs SET stage = 'Applied', applied_at = ?, updated_at = ? WHERE id = ?").run(
    appliedAtIso,
    new Date().toISOString(),
    id,
  );
  const row = getJobRow(db, id);
  if (!row) throw new Error(`Unknown job ${id}`);
  return mapJob(row);
}

// ---------------------------------------------------------------------------
// Application resumes + artifacts
// ---------------------------------------------------------------------------

type ApplicationResumeRow = {
  id: number;
  job_id: number;
  resume_data: string;
  generated_by: string;
  created_at: string;
};

export type StoredApplicationResume = {
  id: number;
  jobId: number;
  resumeData: ResumeDataLike;
  generatedBy: string;
  createdAt: string;
};

/** Persists (or replaces) the single job-bound Application Resume. */
export function saveApplicationResume(
  db: CrmDatabase,
  jobId: number,
  resumeData: ResumeDataLike,
  generatedBy: string,
): void {
  db.prepare(
    `INSERT INTO application_resumes (job_id, resume_data, generated_by, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(job_id) DO UPDATE SET
       resume_data = excluded.resume_data,
       generated_by = excluded.generated_by`,
  ).run(jobId, JSON.stringify(resumeData), generatedBy, new Date().toISOString());
}

export function getApplicationResumeForJob(
  db: CrmDatabase,
  jobId: number,
): StoredApplicationResume | null {
  const row = db
    .prepare("SELECT * FROM application_resumes WHERE job_id = ?")
    .get(jobId) as ApplicationResumeRow | undefined;
  if (!row) return null;
  return {
    id: row.id,
    jobId: row.job_id,
    resumeData: JSON.parse(row.resume_data) as ResumeDataLike,
    generatedBy: row.generated_by,
    createdAt: row.created_at,
  };
}

type ArtifactRow = {
  id: number;
  job_id: number;
  kind: string;
  file_path: string;
  file_name: string;
  byte_size: number;
  created_at: string;
};

function mapArtifact(row: ArtifactRow): Artifact {
  return {
    id: row.id,
    jobId: row.job_id,
    kind: row.kind as Artifact["kind"],
    filePath: row.file_path,
    fileName: row.file_name,
    byteSize: row.byte_size,
    createdAt: row.created_at,
  };
}

export function saveArtifact(
  db: CrmDatabase,
  jobId: number,
  filePath: string,
  fileName: string,
  byteSize: number,
  kind: Artifact["kind"] = "resume-pdf",
): Artifact {
  const result = db
    .prepare(
      `INSERT INTO artifacts (job_id, kind, file_path, file_name, byte_size, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(jobId, kind, filePath, fileName, byteSize, new Date().toISOString());
  const row = db.prepare("SELECT * FROM artifacts WHERE id = ?").get(result.lastInsertRowid) as ArtifactRow;
  return mapArtifact(row);
}

/** Latest resume-pdf artifact reference for a Job, or null. */
export function getArtifactForJob(db: CrmDatabase, jobId: number): Artifact | null {
  const row = db
    .prepare(
      "SELECT * FROM artifacts WHERE job_id = ? AND kind = 'resume-pdf' ORDER BY id DESC LIMIT 1",
    )
    .get(jobId) as ArtifactRow | undefined;
  return row ? mapArtifact(row) : null;
}
