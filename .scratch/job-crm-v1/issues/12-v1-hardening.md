# 12 — Harden and Verify the Complete Local V1

**What to build:** Finish the rewrite as a dependable local product by proving restart recovery, surfacing worker failures, validating the real external integrations, and removing obsolete legacy application paths.

**Blocked by:** 06 — Add Reversible Similar-Title Exclusions; 10 — Review CV Profile Agent Proposals; 11 — Track Outcomes and Export the CRM View.

**Unblocks:** None — completes Local Job CRM V1.

**Status:** ready-for-agent

- [ ] Background Refill, JD, Tailoring, and PDF task states recover safely after app or worker restart without duplicate side effects.
- [ ] The CRM provides a concise processing view for queued, running, failed, retryable, and Human Attention Required work.
- [ ] Repeated commands are idempotent where required, including Refill discovery, JD requests, Tailoring retries, and Artifact replacement.
- [ ] A manual smoke test proves dedicated Chrome Profile login, bounded LinkedIn Refill, lazy JD capture, real OpenCode structured tailoring, real PDF preview/download, and manual Applied transition.
- [ ] Authentication loss and challenge handling are verified without uncontrolled retry loops.
- [ ] Automated checks remain fully offline by using fake external adapters and temporary SQLite while retaining the real Resume Engine.
- [ ] Obsolete legacy UI, localStorage workspace, prompt-copy flow, and dead integration paths are removed once no V1 behavior depends on them.
- [ ] User-facing setup and run documentation explains local startup, Chrome connection, OpenCode connection, data/artifact locations, backup, and troubleshooting.
- [ ] Typecheck, unit tests, browser acceptance tests, production build, and the manual smoke checklist all pass.
- [ ] The resulting V1 matches the published spec with no automatic sourcing, automatic applications, cloud dependency, or legacy-data migration.
