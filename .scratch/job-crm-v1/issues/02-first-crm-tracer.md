# 02 — Prove the First CRM Tracer

**What to build:** Replace the legacy landing experience with the narrowest complete local CRM journey: manually refill from a deterministic fake source, review one scored Job, mark it Interested, generate a real PDF from a fake Agent result, reach Ready, and mark the Job Applied.

**Blocked by:** 01 — Extract the Headless Resume Engine.

**Unblocks:** 03 — Connect Search Settings to a Dedicated Chrome Refill; 05 — Make the New Queue Fast to Triage; 07 — Onboard and Maintain Macro CV Profiles.

**Status:** ready-for-agent

- [ ] A new local database starts empty and becomes the sole source of Job and application state.
- [ ] A minimal Search Target and manual Refill action can request one deterministic fake Job.
- [ ] The Job is deduplicated, receives the agreed 0–100 Priority Score with visible component reasons, and appears in a minimal Jobs table.
- [ ] Marking the Job Interested runs a deterministic fake JD/Tailoring path and persists an Application Resume.
- [ ] The real Headless Resume Engine creates a local PDF Artifact and the Job reaches Ready only after rendering succeeds.
- [ ] Opening the source URL does not change application state; an explicit action records Applied and its timestamp.
- [ ] Refreshing or restarting the application preserves the Job, score, Application Resume, Artifact reference, and Applied state.
- [ ] One browser-level acceptance test proves the entire tracer through the real UI, API, temporary SQLite database, fake external adapters, and real PDF engine.
