# AGF-02 | Proof schedule

All NOT RUN at planning.

| Gate | Indispensable before | Content |
| --- | --- | --- |
| A2-G00 | Readiness submission | Refresh pins against the lockfile (`ai` 7.0.183, Zod 4.6.7, Node 24.19.0). Merge of `main` into the integration branch done (group README). |
| A2-G01 source/offline | Join to `implementation/agent-foundation` | TASKS commands. Legacy `admission`, `fixtures`, `limits`, `registry` and `typed-contracts` tests unchanged. `turn-closure` passes. Module graph shows no new violation (`main` already fails on unrelated script imports, readiness F11). |
| Design | E1-A acceptance | Joint use in AGF-05. The Workflow bundle proof is D1 in AGF-06. |

## Receipt (2026-12-05)

A2-G01 source/offline PASS: `pnpm --filter @offscreen/agents build`, `typecheck`, `test` 62/62 (24 legacy unchanged, 38 new incl. `turn-closure`); `git diff --check` clean; module-graph shows no `packages/ai/agents` entry (main fails on unrelated script imports, F11). One contained `as never` cast at the native `tool()` generics call (Low). Not run: Workflow bundle, native Temporal, independent source review.
