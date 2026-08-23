# Local Job CRM V1 — Dependency and Worktree Plan

This file is the scheduling map for parallel implementation. The canonical acceptance criteria remain in the individual ticket files.

## Dependency graph

```text
01 Headless Resume Engine
└── 02 First CRM Tracer
    ├── 03 Dedicated Chrome Refill
    │   ├── 04 Lazy JD Worker
    │   │   └── 08 OpenCode Tailoring
    │   │       ├── 09 Application Resume Workspace
    │   │       │   └── 11 Outcomes and Excel Export
    │   │       └── 10 CV Profile Agent Proposals
    │   └── 06 Title Exclusions
    ├── 05 New Queue Triage
    │   ├── 06 Title Exclusions
    │   └── 11 Outcomes and Excel Export
    └── 07 Macro CV Profiles
        ├── 08 OpenCode Tailoring
        └── 10 CV Profile Agent Proposals

06 + 10 + 11
└── 12 V1 Hardening
```

## Frontier waves

| Wave | Tickets that may run | Parallelism | Entry condition |
| --- | --- | --- | --- |
| 1 | 01 | 1 | Planning artifacts are committed to the integration branch |
| 2 | 02 | 1 | 01 is merged and verified |
| 3 | 03, 05, 07 | Up to 3 | 02 is merged and verified |
| 4 | 04; 06 when both 03 and 05 are merged | Up to 2 | Each ticket's direct blockers are merged |
| 5 | 08 | 1 | 04 and 07 are merged and verified |
| 6 | 09, 10 | Up to 2 | 08 is merged and verified |
| 7 | 11 | 1 | 05 and 09 are merged and verified |
| 8 | 12 | 1 | 06, 10, and 11 are merged and verified |

The graph is dynamic: start any ticket as soon as every direct blocker is merged. Do not wait for unrelated work in the same nominal wave.

## Worktree rules

1. Maintain one integration branch for Local Job CRM V1. Only verified ticket branches merge into it.
2. Create one branch and one Git worktree per active ticket. A Claude Code session owns exactly one ticket and one worktree.
3. Branch a dependent ticket from the integration branch only after all of its blockers have been merged there. A completed but unmerged blocker does not unblock downstream work.
4. Give every Claude Code session a fresh context containing the full spec, its ticket file, and this dependency map.
5. Parallel tickets must not edit or revert another worktree's changes. Resolve integration conflicts on the ticket branch against the latest integration branch before merge.
6. Use a different local database, artifact directory, application port, and test-output directory per worktree. Never point two worktrees at the same writable runtime state.
7. Only one worktree may control the real dedicated LinkedIn Chrome Profile at a time. All other worktrees use the fake Browser Source.
8. Routine tests use the fake Browser Source and fake Tailoring Agent. Real LinkedIn and OpenCode smoke tests run only in the ticket that owns that integration or in Ticket 12.
9. Prefer additive database migrations in parallel branches. Do not renumber or rewrite a migration already merged into the integration branch.
10. Keep legacy deletion in Ticket 12. Earlier tickets may stop using legacy modules but should avoid broad deletion that creates unnecessary merge conflicts.

## Recommended branch and worktree naming

- Integration branch: `feature/job-crm-v1`
- Ticket branch: `ticket/<NN>-<short-slug>`
- Worktree directory: a sibling directory named `ats-resume-editor-wt-<NN>`

## Merge discipline

- Run the ticket's focused tests and the repo-wide checks before merge.
- Update the integration branch only after the ticket satisfies every acceptance criterion.
- Merge parallel Wave 3 branches one at a time, then rebase or merge the updated integration branch into the remaining branches before their final verification.
- After a ticket is merged, remove its worktree only when no investigation or follow-up remains.
- Recompute the frontier from the individual `Blocked by` lines after every merge.
