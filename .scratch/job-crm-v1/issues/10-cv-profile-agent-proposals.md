# 10 — Review CV Profile Agent Proposals

**What to build:** Add an Agent-assisted Macro CV Profile workflow that compares the current profile with one proposed replacement and saves changes only after explicit acceptance.

**Blocked by:** 07 — Onboard and Maintain Macro CV Profiles; 08 — Generate Evidence-Bound Resumes through OpenCode.

**Unblocks:** 12 — Harden and Verify the Complete Local V1.

**Status:** ready-for-agent

- [ ] The user can ask the Profile Agent to improve the currently selected Macro CV Profile with a free-text objective.
- [ ] The Agent receives the current structured profile and returns a schema-valid proposed profile through the existing OpenCode adapter.
- [ ] Evidence validation prevents unsupported employers, roles, dates, education, skills, and quantitative claims.
- [ ] The UI presents the current and proposed profiles with understandable section-level differences.
- [ ] Accept replaces the current Macro CV Profile only after validation; Reject discards the proposal without changing the profile.
- [ ] Job-specific Application Resumes remain unchanged when a Macro CV Profile proposal is accepted.
- [ ] V1 retains only the current and pending proposed versions and exposes no revision browser or permanent profile history.
- [ ] Tests prove proposal generation, diff display, accept, reject, invalid proposal handling, and isolation from existing applications.
