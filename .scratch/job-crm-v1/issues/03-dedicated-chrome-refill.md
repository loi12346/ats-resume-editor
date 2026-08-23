# 03 — Connect Search Settings to a Dedicated Chrome Refill

**What to build:** Let the user maintain LinkedIn Search Targets, connect a dedicated persistent Chrome Profile, and explicitly refill the New Queue toward 100 unique Job summaries.

**Blocked by:** 02 — Prove the First CRM Tracer.

**Unblocks:** 04 — Fetch Job Descriptions Lazily in the Background; 06 — Add Reversible Similar-Title Exclusions.

**Status:** ready-for-agent

- [ ] The user can add, edit, enable, disable, and remove Search Targets containing keyword, location, and optional CV Profile hint.
- [ ] Search Settings show each target's last run time and new Job count.
- [ ] The app can launch or reconnect to a dedicated persistent Chrome Profile and exposes Connected, Login Required, Crawling, and Failed states.
- [ ] LinkedIn login remains a manual user action and is reused by later Refill runs.
- [ ] Refill starts only after an explicit user action and never runs automatically when New falls below 100.
- [ ] Enabled Search Targets are visited in a fair rotation until New reaches 100 or the targets are exhausted.
- [ ] Refill stores summary metadata only and deduplicates by LinkedIn Job ID with canonical URL fallback.
- [ ] Refill leaves the user's historical batch files and everyday Chrome Profile untouched.
- [ ] Fake and real Browser Source adapters satisfy the same contract; automated acceptance tests remain network-free.
