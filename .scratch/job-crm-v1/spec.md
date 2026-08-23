# Local Job CRM V1

**Status:** ready-for-agent

## Problem Statement

The user currently has disconnected pieces of a job-search workflow: temporary browser-scraping scripts, ad hoc SQLite and spreadsheet outputs, several targeted resume JSON files, and a browser-only resume editor. Sourcing jobs requires manual coordination, crawler state is fragile, job prioritization is not transparent, and application progress is tracked outside the product. The existing resume editor contains a useful PDF rendering engine, but its UI, localStorage workspace, and prompt-copy workflow are not suitable foundations for the desired system.

The user wants a single, local-first Job CRM that handles sourcing, deterministic prefiltering and prioritization, job review, evidence-bound resume tailoring, PDF generation, and manual application tracking. The system must remove the need to source jobs manually without attempting to submit applications automatically.

## Solution

Build a single-user local Job CRM that runs on the user's computer. The CRM will use an editable set of LinkedIn Search Targets and a dedicated persistent Chrome Profile. The user explicitly starts a Refill run; the Crawler Worker then collects enough unique job summaries to bring the New Queue up to 100 jobs. It will never refill automatically.

Every collected Job is deduplicated, checked against reversible global Title Exclusion Rules, and assigned a transparent non-LLM Priority Score. The main Jobs Inbox is a dense table optimized for sorting, filtering, selecting, and bulk marking jobs Not Interested. Viewing a Job does not remove it from the New Queue.

Full job descriptions are fetched lazily by a background worker when the user opens a Job Detail or marks a Job Interested. Marking a Job Interested triggers a Tailoring Run after the JD is available. The system deterministically suggests one of four Macro CV Profiles, then calls a local OpenCode Server for schema-validated, evidence-bound tailoring. The resulting Application Resume is rendered by a headless Resume Engine, stored as a local PDF Artifact, previewed in the Job Detail, and may be edited or regenerated without changing the Macro CV Profile.

The user submits applications manually and updates each Job through a minimal CRM workflow: New, Interested, Ready, Applied, and Interview. The application can later be marked Rejected, Offer, or Withdrawn. Excel is an export format only; SQLite is the sole system of record.

## User Stories

1. As a job seeker, I want one local Job CRM, so that I do not have to coordinate spreadsheets, temporary scripts, and a separate resume editor.
2. As a job seeker, I want all resume and application data stored on my computer, so that my personal career information stays local.
3. As a job seeker, I want the CRM to work without a user account, so that a single-user local workflow remains simple.
4. As a job seeker, I want to configure LinkedIn search keywords, so that the crawler searches the job families I care about.
5. As a job seeker, I want to configure a location for each search, so that results match the markets I can work in.
6. As a job seeker, I want to enable or disable Search Targets, so that I can change sourcing coverage without deleting configuration.
7. As a job seeker, I want to see when each Search Target last ran and how many new Jobs it produced, so that I can understand search effectiveness.
8. As a job seeker, I want Search Targets processed fairly, so that one high-volume keyword does not dominate the New Queue.
9. As a job seeker, I want a dedicated persistent Chrome Profile for LinkedIn, so that crawler login state is isolated from my everyday browser.
10. As a job seeker, I want to log in to LinkedIn manually once, so that the crawler can reuse the authorized session on later runs.
11. As a job seeker, I want the CRM to show whether the LinkedIn Browser Profile is connected, needs login, or is crawling, so that browser problems are obvious.
12. As a job seeker, I want the crawler browser to remain visible but not steal focus, so that I can intervene for login or CAPTCHA without disrupting normal work.
13. As a job seeker, I want to start sourcing with a Refill to 100 action, so that crawling always happens under my control.
14. As a job seeker, I want Refill disabled or treated as a no-op when the New Queue already contains 100 Jobs, so that it never creates an oversized inbox.
15. As a job seeker, I want the CRM to show a refill suggestion when the New Queue is below 100, so that I know when more sourcing would be useful.
16. As a job seeker, I want the CRM never to refill automatically, so that it does not access LinkedIn unexpectedly.
17. As a job seeker, I want each Refill run to stop when the New Queue reaches 100 or enabled searches are exhausted, so that request volume is bounded.
18. As a job seeker, I want LinkedIn Jobs deduplicated by stable Job identity, so that the same posting never appears repeatedly.
19. As a job seeker, I want previously collected Jobs remembered across runs, so that deduplication survives application restarts.
20. As a job seeker, I want Refill to collect job summaries before full JDs, so that the New Queue fills quickly.
21. As a job seeker, I want every collected Job to include its title, company, location, posting date, source URL, and source Search Target, so that I can triage it without opening LinkedIn.
22. As a job seeker, I want unsuitable seniority levels filtered or penalized deterministically, so that obvious mismatches do not consume attention.
23. As a job seeker, I want every visible Job to receive a non-LLM Priority Score, so that ranking is fast and free of model cost.
24. As a job seeker, I want Priority Score to weight title fit at 50 points, location at 20, seniority at 20, and recency at 10, so that ranking reflects the agreed priorities.
25. As a job seeker, I want to see each Priority Score component, so that the ranking is explainable rather than a black-box AI score.
26. As a job seeker, I want the highest-priority Jobs shown first by default, so that I review the best opportunities first.
27. As a job seeker, I want a dense table Inbox, so that I can compare many Jobs efficiently.
28. As a job seeker, I want to sort and filter the Inbox by score, status, title, company, location, date, and suggested CV Profile, so that I can focus a review session.
29. As a job seeker, I want to select multiple Jobs and mark them Not Interested in one action, so that I can clear irrelevant results quickly.
30. As a job seeker, I want Select All to operate on the current filtered result set, so that bulk actions match what I can see.
31. As a job seeker, I want opening or viewing a Job to leave it in New, so that accidental views do not count as decisions.
32. As a job seeker, I want only Interested or Not Interested decisions to remove a Job from the New Queue, so that the queue represents unresolved work.
33. As a job seeker, I want to create an Exclude Similar Title rule from an irrelevant Job, so that comparable titles are prefiltered on future runs.
34. As a job seeker, I want Title Exclusion Rules to use deterministic normalized fuzzy title matching, so that exclusion does not require an LLM.
35. As a job seeker, I want every Title Exclusion Rule recorded with its source title, creation time, active state, and match count, so that I can understand its effect.
36. As a job seeker, I want excluded Jobs retained as hidden filtered records with the matching rule, so that exclusions do not destroy potentially useful Jobs.
37. As a job seeker, I want to disable or delete a Title Exclusion Rule, so that I can reconsider a job family if my circumstances change.
38. As a job seeker, I do not want the system to infer exclusion rules silently from my Not Interested actions, so that it never learns an unintended preference.
39. As a job seeker, I want a Job Detail panel to open from the table without losing my review context, so that triage remains fast.
40. As a job seeker, I want a full JD fetched only when I open a Job Detail or mark a Job Interested, so that the crawler avoids unnecessary detail-page requests.
41. As a job seeker, I want JD scraping to continue in the background after I leave the Job Detail, so that navigation does not cancel work.
42. As a job seeker, I want to see whether the JD is queued, scraping, ready, or failed, so that asynchronous progress is understandable.
43. As a job seeker, I want the JD Worker to process one LinkedIn detail page at a time and retry only a bounded number of times, so that access remains controlled.
44. As a job seeker, I want the queue to pause and alert me when LinkedIn requires login, CAPTCHA, or other human action, so that failures do not loop indefinitely.
45. As a job seeker, I want four initial Macro CV Profiles created from my compatible resume JSON files, so that the CRM starts with my real resume directions.
46. As a job seeker, I want the initial profiles named Account Management, SME & Growth Account Management, Sales Operations, and Marketplace & Operations, so that company-specific source files become reusable career directions.
47. As a job seeker, I want source company and JD bindings removed from imported Macro CV Profiles, so that profiles are not tied to their original applications.
48. As a job seeker, I want to maintain structured contact, summary, skills, experience, projects, and education content for each CV Profile, so that the Resume Engine receives validated data.
49. As a job seeker, I want each Search Target and Job title to contribute to a deterministic suggested CV Profile, so that Interested is normally a one-click action.
50. As a job seeker, I want to override the suggested CV Profile from Job Detail, so that an incorrect automatic choice is easy to fix.
51. As a job seeker, I want marking a Job Interested to fetch its JD if needed and then start a Tailoring Run, so that resume preparation is automatic only after I express interest.
52. As a job seeker, I want the CRM to check OpenCode Server health before starting tailoring, so that configuration problems fail clearly.
53. As a job seeker, I want Tailoring Runs to request schema-validated ResumeData, so that malformed model prose never reaches PDF rendering.
54. As a job seeker, I want the Tailoring Agent to work only from the selected CV Profile and JD, so that each output has a clear evidence boundary.
55. As a job seeker, I want the Tailoring Agent to rewrite summaries and bullets, reorder content, remove irrelevant content, and use supported JD vocabulary, so that each resume is targeted.
56. As a job seeker, I want the Tailoring Agent forbidden from changing employers, roles, dates, education, contact details, or unsupported metrics and skills, so that it cannot fabricate my history.
57. As a job seeker, I want a failed or invalid Tailoring Run recorded with a useful error and retry action, so that failures are recoverable.
58. As a job seeker, I want every Tailoring Run associated with its Job, CV Profile snapshot, model, prompt version, input JD, result, timestamps, and status, so that generated resumes are auditable.
59. As a job seeker, I want job-specific tailoring never to write back into a Macro CV Profile, so that one application cannot corrupt a long-lived profile.
60. As a job seeker, I want a CV Profile Agent to propose a complete candidate version beside the current profile, so that I can improve macro content with LLM help.
61. As a job seeker, I want to compare the current CV Profile and Agent proposal, so that I can understand the proposed changes.
62. As a job seeker, I want to accept a CV Profile proposal to replace the current profile or reject it entirely, so that updates remain under my control.
63. As a job seeker, I do not want a permanent CV Profile revision history in V1, so that version management stays simple.
64. As a job seeker, I want each successful Tailoring Run to create an Application Resume bound to one Job, so that every application has the right document.
65. As a job seeker, I want the Application Resume to remain independent from its Macro CV Profile after generation, so that later profile edits do not silently change an existing application.
66. As a job seeker, I want to preview the generated PDF in Job Detail, so that I can inspect it before applying.
67. As a job seeker, I want to edit the job-specific summary, skills, and bullets and regenerate its PDF, so that I can make final corrections without changing the Macro CV Profile.
68. As a job seeker, I want to change the base CV Profile and rerun tailoring, so that a Job can be reframed when the first profile choice was wrong.
69. As a job seeker, I want to reset manual edits to the latest Agent output, so that experimentation is reversible without maintaining full history.
70. As a job seeker, I want PDF generation to happen in a headless backend engine, so that the browser UI is not required to create artifacts.
71. As a job seeker, I want the PDF Artifact and layout analysis stored locally and linked to its Application Resume, so that the CRM can preview and download it reliably.
72. As a job seeker, I want a PDF generation failure to prevent Ready status and provide a retry action, so that an unusable application is never presented as ready.
73. As a job seeker, I want Ready status after a valid Application Resume and PDF Artifact exist, so that the Inbox clearly identifies applications I can submit.
74. As a job seeker, I want an Open LinkedIn action that does not automatically mark a Job Applied, so that viewing and submitting remain distinct.
75. As a job seeker, I want to mark a Job Applied manually and record the application time, so that the CRM reflects what I actually submitted.
76. As a job seeker, I want to move an Applied Job to Interview, so that I can track employer responses.
77. As a job seeker, I want to record Rejected, Offer, or Withdrawn outcomes, so that the application pipeline has a meaningful result.
78. As a job seeker, I want future interview-preparation features to have an Interview stage to attach to, so that V1 does not block later agentic expansion.
79. As a job seeker, I want background task progress and failures visible in the CRM, so that local workers never fail silently.
80. As a job seeker, I want background tasks to survive page navigation and retain enough status to recover after an app restart, so that asynchronous work is dependable.
81. As a job seeker, I want to export the currently filtered Jobs and application data to Excel, so that I can audit or share a snapshot when needed.
82. As a job seeker, I want Excel export to be one-way, so that spreadsheets never become a competing source of truth.
83. As a job seeker, I want the CRM to start with an empty Job database, so that obsolete batch data does not pollute the new workflow.
84. As a job seeker, I want old SQLite, JSON, Markdown, and Excel batch files left untouched, so that the rewrite never damages historical artifacts.

## Implementation Decisions

- The product is a single local TypeScript application composed of a Next.js CRM, SQLite persistence, local background workers, an OpenCode adapter, a browser-crawling adapter, and a headless Resume Engine.
- The application binds to the local machine and is designed for one user. Authentication, remote synchronization, and cloud deployment are not required in V1.
- SQLite is the only system of record. Excel is a generated export and is never imported as live CRM state.
- Existing batch databases and spreadsheets are not migrated. The new Job database starts empty.
- Existing temporary crawler scripts are not reused. Required crawler behavior is reimplemented behind a browser-source adapter.
- The existing resume editor is treated as legacy UI. Its localStorage workspace, prompt-copy workflow, current editor composition, and visual design are replaced.
- The reusable legacy assets are ResumeData normalization, the PDF layout/writer, local fonts, PDF layout analysis, and relevant tests. The Resume Engine is refactored to accept font bytes or a server-side font provider rather than fetching browser-relative font URLs.
- The Resume Engine exposes a small headless contract that accepts validated ResumeData and returns PDF bytes plus layout analysis. It contains no CRM persistence or UI behavior.
- The Browser Source adapter owns Chrome automation. It uses a dedicated persistent Chrome user-data directory, a visible headed browser, and a one-time manual LinkedIn login.
- Refill is always explicit. The CRM surfaces a suggestion when New count is below 100, but only a user command starts a crawl.
- A Refill Run rotates through enabled Search Targets until the New Queue reaches 100 or the enabled targets are exhausted. The system records per-target run results.
- A Search Target contains a LinkedIn search keyword, location, enabled state, and profile hint. Initial targets may be seeded from the prior 18-family-by-2-location search plan, but they are editable CRM data rather than hard-coded crawler logic.
- Job identity uses the LinkedIn Job ID as the primary external identity, with normalized canonical URL as a fallback. Duplicate discovery updates source metadata rather than creating another Job.
- Refill initially persists only summary metadata. Full JD content is a separately tracked lazy artifact.
- Job Detail and Interested both request the same idempotent JD Scrape Task. Multiple requests for the same Job coalesce rather than opening duplicate browser work.
- JD Scrape Tasks are durable SQLite-backed background tasks. They continue after page navigation, use concurrency one for LinkedIn detail pages, have bounded retries, and pause for human attention on authentication or challenge states.
- The New Queue contains unresolved Jobs whose CRM status is New and which are not hidden by an active Title Exclusion Rule. Merely viewing a Job does not change its status.
- Not Interested is an explicit terminal triage decision for V1. Bulk actions apply to selected Jobs or all Jobs in the current filtered result set.
- Title Exclusion Rules are global, deterministic, reversible, and based only on normalized fuzzy title matching. No embeddings or LLM calls are used.
- Jobs matching an active Title Exclusion Rule are retained with a filtered state and the matching rule ID. Disabling a rule allows the user to find and restore affected Jobs.
- The system never creates an exclusion rule from behavior automatically. A user explicitly invokes Exclude Similar Title.
- Priority Score is a deterministic 0–100 score: title fit 50, location fit 20, seniority fit 20, and recency 10. Each component and reason is persisted or reproducible and displayed in the UI.
- CV Profile suggestion is deterministic and based on Search Target/profile hints plus normalized Job title fit. The selected profile can be overridden before regeneration.
- Four initial CV Profiles are imported from compatible JSON data and generalized to Account Management, SME & Growth Account Management, Sales Operations, and Marketplace & Operations. Company-specific application metadata and JDs are not retained in the Macro CV Profiles.
- CV Profiles use validated structured ResumeData. They are long-lived macro career directions, not per-application documents.
- CV Profile Agent proposals use a two-version workflow: current and proposed. Accept replaces the current profile; reject discards the proposal. V1 has no persistent revision browser or multi-version history.
- OpenCode runs as a local headless server and is accessed through its typed SDK or HTTP contract. Server URL, provider, model, and health are configurable local settings.
- Tailoring requests use JSON Schema structured output with validation and bounded retry. Free-form model text is not accepted as Application Resume data.
- The Tailoring Agent receives an immutable snapshot of the selected CV Profile and the cached JD. Its prompt and validation rules enforce evidence-bound rewriting.
- Immutable factual fields include contact identity, employers, roles, dates, education, and quantitative claims. Tailoring may select, reorder, omit, or rewrite supported content but may not invent unsupported facts.
- A Tailoring Run records Job, source CV Profile snapshot, model identity, prompt version, input JD, structured result, status, error, and timestamps.
- Application Resume is the job-bound editable ResumeData produced by a successful Tailoring Run. Editing it never mutates its source CV Profile.
- Changing the selected CV Profile creates a new Tailoring Run and replaces the current Application Resume only after successful generation. V1 retains the latest Agent result needed for Reset, not a full document history.
- PDF Artifacts are generated locally, stored in an application-managed artifact directory, and referenced by database metadata. Ready requires both valid Application Resume data and a successfully generated PDF.
- Opening a source URL never changes application status. Applied is always an explicit user action with a timestamp.
- User-facing CRM stages are New, Interested, Ready, Applied, Interview, Rejected, Offer, Withdrawn, and Not Interested. Processing statuses for JD scraping, tailoring, and PDF rendering are tracked separately.
- The primary Jobs experience is a high-density table with bulk selection and a right-side Job Detail. Kanban is not part of V1.
- Export uses the current filters and produces a one-way Excel snapshot of Job, score, selected profile, application stage, and relevant timestamps.

## Testing Decisions

- The primary acceptance seam is the real CRM user interface backed by a temporary SQLite database. Tests exercise the full user-visible path through UI, API, application orchestration, background task state, persistence, and PDF Artifact creation.
- Browser acceptance tests use deterministic fake Browser Source and fake Tailoring Agent adapters. Automated tests never require a live LinkedIn session, CAPTCHA handling, OpenCode credentials, model spending, or internet access.
- The real Resume Engine is used within the acceptance seam so that Ready behavior proves a PDF Artifact can actually be generated from the structured Agent result.
- External behavior is asserted: visible queue counts, persisted status transitions, score explanations, background progress, generated download availability, and recoverable failures. Tests do not assert private component structure, SQL query shape, or worker implementation details.
- Adapter contracts are explicit for browser sourcing, JD retrieval, tailoring, and resume rendering. Contract tests prove that real and fake adapters return the same observable result shapes.
- Existing Vitest tests for PDF layout, pagination, embedded fonts, text extraction, health analysis, resume normalization, and document export are retained as prior art for pure engine tests.
- New deterministic unit tests are appropriate for title normalization, fuzzy exclusion matching, Priority Score calculation, CV Profile suggestion, evidence-bound output validation, and CRM state-transition rules.
- Persistence tests use isolated temporary SQLite databases and verify migrations, uniqueness constraints, task idempotency, restart recovery, and transactional state changes through public repository or application interfaces.
- Worker tests use fake clocks and bounded retry policies. They verify task coalescing, concurrency-one JD scraping, recoverable failure, human-attention pause, and continuation after page navigation or process restart.
- PDF tests verify valid bytes, page references, embedded fonts, extractable English text, and layout analysis. A multi-page warning does not by itself make PDF generation fail.
- A small manual smoke-test checklist covers the real dedicated Chrome Profile, one-time LinkedIn login, a bounded Refill run, lazy JD scraping, real OpenCode health and structured output, PDF preview/download, and manual Applied transition.
- Live LinkedIn and live OpenCode tests are never required for routine automated test runs.

## Out of Scope

- Automatic submission of job applications or completion of employer application forms.
- Automatic LinkedIn crawling on a timer, at application startup, or whenever New falls below 100.
- Reuse of the user's everyday Chrome Profile.
- Cloud hosting, remote access, multi-device synchronization, login, multi-user roles, or hosted storage.
- Migration of legacy batch databases, visited IDs, spreadsheets, raw JD Markdown, or old application statuses.
- Treating Excel as an editable or importable source of truth.
- LLM-based initial filtering, scoring, exclusion-rule learning, or job discovery.
- Silent preference learning from Not Interested actions.
- Full CV Profile revision history, branching, Git storage, or historical diff browsing.
- Automatic promotion of job-specific resume edits back into Macro CV Profiles.
- Interview preparation agents, company research agents, interview question generation, or interview-note workflows.
- Email ingestion, recruiter-message tracking, calendar integration, reminders, or follow-up automation.
- Kanban as the primary job-review experience.
- Chinese/CJK PDF output. V1 preserves the existing English resume use case.
- DOCX as a required application artifact. Existing DOCX capability may remain reusable but PDF is the V1 application artifact.
- Mobile-first UI or remote mobile access.

## Further Notes

- The existing local resume JSON files are compatible with the legacy ResumeData structure and can seed the four Macro CV Profiles without parsing PDF or DOCX.
- Source JSON files and historical batch files remain untouched in their original locations. Initialization reads/imports copies only when explicitly run.
- LinkedIn markup and access behavior are external instability risks. The Browser Source adapter must isolate selectors and surface authentication/challenge states rather than hiding failures.
- OpenCode is an execution dependency, not the CRM system of record. All business state, run status, structured results, and Artifact references belong to SQLite.
- The first implementation should prove a narrow end-to-end tracer: configure one Search Target, run a bounded Refill with a fake source, review one Job, mark it Interested, produce a schema-valid Application Resume and real PDF, then mark it Applied. Later tickets expand real browser integration, bulk triage, profile maintenance, and export around that proven path.
