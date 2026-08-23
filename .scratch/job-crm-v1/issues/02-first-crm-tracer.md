# 02 — Prove the First CRM Tracer

**What to build:** Replace the legacy landing experience with the narrowest complete local CRM journey: manually refill from a deterministic fake source, review one scored Job, mark it Interested, generate a real PDF from a fake Agent result, reach Ready, and mark the Job Applied.

**Blocked by:** 01 — Extract the Headless Resume Engine.

**Unblocks:** 03 — Connect Search Settings to a Dedicated Chrome Refill; 05 — Make the New Queue Fast to Triage; 07 — Onboard and Maintain Macro CV Profiles.

**Status:** complete (merged as 23d101c)

- [x] A new local database starts empty and becomes the sole source of Job and application state.
- [x] A minimal Search Target and manual Refill action can request one deterministic fake Job.
- [x] The Job is deduplicated, receives the agreed 0–100 Priority Score with visible component reasons, and appears in a minimal Jobs table.
- [x] Marking the Job Interested runs a deterministic fake JD/Tailoring path and persists an Application Resume.
- [x] The real Headless Resume Engine creates a local PDF Artifact and the Job reaches Ready only after rendering succeeds.
- [x] Opening the source URL does not change application state; an explicit action records Applied and its timestamp.
- [x] Refreshing or restarting the application preserves the Job, score, Application Resume, Artifact reference, and Applied state.
- [x] One browser-level acceptance test proves the entire tracer through the real UI, API, temporary SQLite database, fake external adapters, and real PDF engine.

## Comments

### Implementation summary (2026-08-23)

Tracer proven end-to-end. Commits on `ticket/02-first-crm-tracer`:
`b0a18da` (priority score + domain types), `c4a4564` (SQLite persistence,
dedup, restart recovery), `8e0aab2` (adapter contracts, fakes, CrmService),
`06120b9` (landing UI + API routes), `9f5ae7a` (green Playwright e2e +
root-cause fixes).

### Architecture decisions

- **SQLite via `better-sqlite3`** — sync API suits Next route handlers; idempotent
  versioned migrations in `src/lib/crm/db.ts`; DB at `CRM_DATA_DIR` (default
  `.crm-data/`, gitignored). Repositories expose `upsertJobFromRefill`,
  `findJobByIdentity` (LinkedIn ID primary, canonical-URL fallback).
- **Contract-first adapters** (`src/lib/crm/adapters.ts`): `BrowserSource` and
  `TailoringAgent` interfaces with deterministic fakes (one canned job per
  process; schema-valid ResumeData from profile+JD keywords, no network).
  Tickets 03/08 implement the same contracts.
- **Thin orchestration** in `CrmService.refill / markInterested / markApplied`;
  route handlers under `/api/crm/*` stay trivial. Interested = fake JD → fake
  agent → persist Application Resume → REAL `generateResumePdf` via
  `loadNodePdfFonts` → artifact file in `CRM_ARTIFACTS_DIR`.
- Legacy editor moved to `/legacy` (deletion deferred to Ticket 12).
- E2E: Playwright, port 3177, temp DB + artifact dirs per run, restarts the
  real dev server mid-test to prove persistence.

### Root causes found during e2e debugging (fixed in `9f5ae7a`)

1. `better-sqlite3` was being bundled by Next → all CRM API routes failed in
   browser (curl worked; UI showed `…`). Fix: `serverExternalPackages`.
2. Next 16 blocks cross-origin dev resources from `127.0.0.1` → every
   client-side fetch failed under Playwright. Fix: `allowedDevOrigins`.

### Acceptance criteria → proof

- Empty DB as sole record: e2e step 1 + `db.test.ts` (fresh DB empty; restart
  recovery tests).
- Minimal target + manual refill: e2e step 2 (`refill-status`, one row).
- Dedup + visible score reasons: `db.test.ts` dedup cases (LinkedIn-ID
  primary, URL fallback, stage preservation); e2e asserts all four component labels; manual run showed total 97
  with per-component reasons.
- Interested → persisted Application Resume: e2e step 5 (detail shows resume
  by `fake-tailoring-agent`).
- Real engine PDF + Ready only after render: artifact endpoint returned
  `%PDF-1.4`, 4.5 MB file in artifacts dir; stage flips Ready post-render.
- Open URL status-neutral: e2e asserts link attributes then reloads; stage
  still New.
- Applied explicit + timestamped: e2e step 6 (timestamp regex).
- Refresh/restart preservation: e2e steps 7–8 (reload + full server restart;
  SQLite header checked on disk).

### Deviations

None from acceptance criteria. Note for Ticket 05+: row-level PDF link is a
Ready-only affordance; after Applied the artifact is reached from Job Detail.
Also deferred to later tickets (review findings, not blockers): processing
statuses remain conflated with the Interested stage until Ticket 05 separates
them per spec; `recordApplied` does not yet guard stage transitions (UI only
exposes Applied on Ready) — hardening belongs to Ticket 11/12.

### Review-fix commit

Code-review findings addressed in `fix(crm): address dual-axis review
findings` — removed duplicate `ApplicationResume` type + dead UI code,
deduped canonical-URL normalization into `db.normalizeCanonicalUrl`, moved
`@types/better-sqlite3` to devDependencies, added JSON-error handling to
GET /api/crm/jobs/[id]. Full suite re-verified green after fixes.
