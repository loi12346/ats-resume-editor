# 05 — Make the New Queue Fast to Triage

**What to build:** Turn the minimal Jobs table into a high-density review Inbox where the user can compare, filter, select, and resolve close to 100 New Jobs efficiently.

**Blocked by:** 02 — Prove the First CRM Tracer.

**Unblocks:** 06 — Add Reversible Similar-Title Exclusions; 11 — Track Outcomes and Export the CRM View.

**Status:** ready-for-agent

- [ ] The Jobs Inbox shows selection, Priority Score, title, company, location, posting date, suggested CV Profile, CRM stage, and processing indicators.
- [ ] The default order places the highest Priority Score first.
- [ ] The user can sort and filter by score, stage, title, company, location, date, and suggested CV Profile.
- [ ] Selecting a row opens a right-side Job Detail without losing the current Inbox filters and scroll context.
- [ ] Viewing a Job does not remove it from New or reduce New stock.
- [ ] The user can mark selected Jobs Not Interested in one action.
- [ ] Select All Filtered affects the complete filtered result set and clearly reports the number of affected Jobs.
- [ ] New stock counts only unresolved visible New Jobs and shows Refill Suggested below 100 without starting a crawl.
- [ ] Browser-level tests cover sorting, filtering, selection, bulk Not Interested, viewed-stays-New, and stock counting.
