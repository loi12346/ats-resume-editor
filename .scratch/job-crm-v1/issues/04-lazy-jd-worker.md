# 04 — Fetch Job Descriptions Lazily in the Background

**What to build:** Fetch and cache a full JD only when the user opens Job Detail or marks a Job Interested, while durable background processing continues independently of page navigation.

**Blocked by:** 03 — Connect Search Settings to a Dedicated Chrome Refill.

**Unblocks:** 08 — Generate Evidence-Bound Resumes through OpenCode.

**Status:** ready-for-agent

- [ ] Opening Job Detail for a Job without a JD creates one idempotent JD Scrape Task and immediately shows the available summary metadata.
- [ ] Marking a Job Interested requests the same task rather than creating duplicate browser work.
- [ ] JD state is visible as Queued, Scraping, Ready, Failed, or Human Attention Required.
- [ ] Navigating away from Job Detail does not cancel the task, and returning shows current progress or cached JD content.
- [ ] The worker processes LinkedIn detail pages with concurrency one and bounded retry.
- [ ] Authentication loss, CAPTCHA, or challenge detection pauses relevant work and surfaces a clear user action instead of looping.
- [ ] Completed JD content and source metadata persist across application restart.
- [ ] Interested work waits for JD readiness and can continue automatically after the JD succeeds.
- [ ] Acceptance tests prove task coalescing, navigation independence, bounded failure, and restart recovery with a fake Browser Source.
