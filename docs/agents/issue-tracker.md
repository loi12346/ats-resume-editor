# Issue tracker: Local Markdown

Issues and specs for this repo live as Markdown files in `.scratch/`.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`.
- The feature spec is `.scratch/<feature-slug>/spec.md`.
- Implementation issues are one file per ticket at `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` in dependency order.
- Never combine multiple implementation tickets into one file.
- Triage state is recorded as a `Status:` line near the top of each issue file. See `triage-labels.md` for the role strings.
- Comments and conversation history append under a `## Comments` heading.

## Skill operations

- When a skill says to publish to the issue tracker, create or update the relevant file under `.scratch/<feature-slug>/`.
- When a skill says to fetch a ticket, read the referenced local Markdown file in full.
- Blocking edges are recorded in each ticket's `Blocked by:` line.
- An implementation agent works the frontier: any `ready-for-agent` ticket whose blockers are complete.
