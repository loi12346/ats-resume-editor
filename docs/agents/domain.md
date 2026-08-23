# Domain docs

This repo uses a single-context domain documentation layout.

## Before exploring

- Read `CONTEXT.md` at the repo root when it exists.
- Read ADRs under `docs/adr/` that affect the area being changed.
- If these files do not exist, proceed silently. Domain-modeling workflows create them only when needed.

## Vocabulary

- Use domain terms as defined in `CONTEXT.md` in specs, ticket titles, test names, and implementation notes.
- Do not silently introduce synonyms for defined concepts.
- Treat a missing or ambiguous term as a domain-modeling gap.

## ADR conflicts

If proposed work conflicts with an existing ADR, surface the conflict explicitly rather than overriding the decision silently.
