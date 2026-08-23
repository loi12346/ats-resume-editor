# 11 — Track Outcomes and Export the CRM View

**What to build:** Complete the manual application pipeline through interview outcomes and let the user export the currently filtered CRM view as a one-way Excel snapshot.

**Blocked by:** 05 — Make the New Queue Fast to Triage; 09 — Edit and Regenerate an Application Resume.

**Unblocks:** 12 — Harden and Verify the Complete Local V1.

**Status:** ready-for-agent

- [ ] Ready Jobs can be marked Applied only by an explicit user action, recording the application timestamp.
- [ ] Applied Jobs can move to Interview, and Interview Jobs can move to Rejected, Offer, or Withdrawn with transition timestamps.
- [ ] Invalid stage transitions are prevented with a clear explanation.
- [ ] Opening LinkedIn or downloading a PDF never marks a Job Applied automatically.
- [ ] The Inbox can filter by every V1 CRM stage and display relevant status timestamps in Job Detail.
- [ ] Export produces an Excel file containing the complete current filtered result set, not only the visible page.
- [ ] Export includes Job identity, source URL, score components, selected CV Profile, CRM stage, and relevant timestamps.
- [ ] The exported workbook is readable and preserves URLs and dates in useful cell types.
- [ ] No Excel import or bidirectional synchronization is introduced.
- [ ] Tests cover valid and invalid transitions, timestamp persistence, source-link behavior, filtered export scope, and workbook readability.
