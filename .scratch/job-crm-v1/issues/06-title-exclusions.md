# 06 — Add Reversible Similar-Title Exclusions

**What to build:** Let the user turn an irrelevant Job title into a global deterministic exclusion rule that prefilters similar future Jobs without destroying their records.

**Blocked by:** 03 — Connect Search Settings to a Dedicated Chrome Refill; 05 — Make the New Queue Fast to Triage.

**Unblocks:** 12 — Harden and Verify the Complete Local V1.

**Status:** ready-for-agent

- [ ] A user can invoke Exclude Similar Title from a Job and create a global rule from its normalized title.
- [ ] Matching uses deterministic, explainable title normalization and fuzzy token similarity without embeddings or LLM calls.
- [ ] Every rule records its source title, creation time, active state, and affected Job count.
- [ ] Refill applies active rules before a discovered Job enters the visible New Queue.
- [ ] A filtered Job remains persisted with the matching rule and can be inspected later.
- [ ] The user can list, disable, and delete rules and restore affected Jobs for reconsideration.
- [ ] Plain Not Interested never creates or modifies an exclusion rule automatically.
- [ ] Tests cover punctuation/case normalization, near-title matching, non-matches, future prefiltering, rule reversal, and retained filtered records.
