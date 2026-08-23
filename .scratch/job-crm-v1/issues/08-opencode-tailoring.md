# 08 — Generate Evidence-Bound Resumes through OpenCode

**What to build:** Replace the fake tailoring path with a local OpenCode integration that produces schema-valid, evidence-bound Application Resumes and real PDF Artifacts after the user marks a Job Interested.

**Blocked by:** 04 — Fetch Job Descriptions Lazily in the Background; 07 — Onboard and Maintain Macro CV Profiles.

**Unblocks:** 09 — Edit and Regenerate an Application Resume; 10 — Review CV Profile Agent Proposals.

**Status:** ready-for-agent

- [ ] Local settings configure the OpenCode Server URL, provider, model, and prompt version without storing CRM business state in OpenCode.
- [ ] The CRM checks OpenCode health and reports unavailable or misconfigured states before starting a Tailoring Run.
- [ ] Interested waits for a cached JD, selects the suggested or overridden CV Profile, and sends an immutable profile snapshot plus JD to OpenCode.
- [ ] Tailoring requests require JSON Schema structured output and reject free-form or malformed responses after bounded retry.
- [ ] Validation prevents changes to identity, employers, roles, dates, education, and unsupported quantitative claims or skills.
- [ ] A Tailoring Run records Job, profile snapshot, model, prompt version, JD input, structured result, status, error, and timestamps.
- [ ] A successful run creates an independent Application Resume and real PDF Artifact, then moves the Job to Ready.
- [ ] A failed validation, OpenCode error, or PDF error leaves the Job recoverable and exposes a retry action without corrupting the previous resume.
- [ ] Automated acceptance tests use a schema-compatible fake Agent; a separate contract/manual smoke test covers the real local OpenCode Server.
