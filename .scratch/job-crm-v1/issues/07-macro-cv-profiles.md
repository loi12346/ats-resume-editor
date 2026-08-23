# 07 — Onboard and Maintain Macro CV Profiles

**What to build:** Initialize the CRM with four reusable Macro CV Profiles from the user's compatible JSON resumes and provide structured maintenance plus deterministic profile suggestion.

**Blocked by:** 01 — Extract the Headless Resume Engine; 02 — Prove the First CRM Tracer.

**Unblocks:** 08 — Generate Evidence-Bound Resumes through OpenCode; 10 — Review CV Profile Agent Proposals.

**Status:** ready-for-agent

- [ ] The user can explicitly import copies of the four compatible resume JSON files without modifying their source files.
- [ ] Imported profiles are generalized and named Account Management, SME & Growth Account Management, Sales Operations, and Marketplace & Operations.
- [ ] Company-specific application metadata, source URLs, and JDs are excluded from Macro CV Profile state.
- [ ] The CV Profile page edits validated contact, summary, skills, experience, projects, and education data.
- [ ] Invalid imported or edited ResumeData is rejected with actionable field errors.
- [ ] Each Search Target may carry a profile hint, and Job title fit contributes to a deterministic suggested CV Profile.
- [ ] Job Detail displays the suggested profile and lets the user override it without invoking an LLM.
- [ ] A real PDF preview can be generated from each valid Macro CV Profile through the Headless Resume Engine.
- [ ] Tests prove compatible import, generalization, source-file preservation, validation, deterministic suggestion, override, and PDF preview.
