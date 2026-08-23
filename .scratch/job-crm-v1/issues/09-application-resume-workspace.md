# 09 — Edit and Regenerate an Application Resume

**What to build:** Give each Ready Job a focused resume workspace where the user can preview, download, edit, reset, switch Macro CV Profile, and regenerate the job-specific Application Resume.

**Blocked by:** 08 — Generate Evidence-Bound Resumes through OpenCode.

**Unblocks:** 11 — Track Outcomes and Export the CRM View.

**Status:** ready-for-agent

- [ ] Job Detail shows the current Application Resume and an embedded preview of its PDF Artifact.
- [ ] The user can download the current PDF using a stable job-specific filename.
- [ ] The user can edit job-specific summary, skills, and bullets and regenerate the PDF without calling OpenCode.
- [ ] Manual edits affect only the Application Resume and never mutate its source Macro CV Profile.
- [ ] Reset restores the latest successful Agent output and regenerates its PDF without maintaining full document history.
- [ ] Changing the selected Macro CV Profile starts a new Tailoring Run and replaces the current Application Resume only after success.
- [ ] Regenerate reruns tailoring with the current JD and selected profile while preserving the previous usable Artifact until success.
- [ ] PDF rendering failure prevents Ready and provides a retry action; multi-page layout remains a warning rather than an automatic failure.
- [ ] Browser-level tests prove preview, download, manual edit, reset, profile switch, regeneration, failure preservation, and profile isolation.
