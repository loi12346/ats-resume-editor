# 01 — Extract the Headless Resume Engine

**What to build:** Make resume PDF generation available as a backend capability that accepts validated ResumeData and returns PDF bytes plus layout analysis without requiring the legacy browser editor.

**Blocked by:** None — can start immediately.

**Unblocks:** 02 — Prove the First CRM Tracer.

**Status:** ready-for-agent

- [ ] A documented engine contract accepts normalized ResumeData and an explicit server-side font source.
- [ ] The contract returns valid PDF bytes and layout analysis in a Node runtime without depending on `window`, `document`, browser-relative font URLs, or implicit global fetch behavior.
- [ ] Missing or invalid font data produces a clear typed failure instead of a corrupt PDF.
- [ ] Existing one-page and multi-page layout behavior remains externally compatible.
- [ ] Generated PDFs retain embedded fonts and extractable English text.
- [ ] Existing PDF layout, pagination, health, and font tests continue to pass through the new engine boundary.
- [ ] At least one test proves the headless contract from ResumeData input to readable PDF output.
