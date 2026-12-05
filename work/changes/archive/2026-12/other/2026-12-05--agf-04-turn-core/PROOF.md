# AGF-04 | Proof schedule

All NOT RUN at planning.

| Gate | Indispensable before | Content |
| --- | --- | --- |
| A4-G01 source/offline | Join | TASKS commands. `turn-closure` passes with `run-turn` included. No edits to legacy paths. |
| Design | E1-A acceptance | Actual LLM lane and components in AGF-05. Workflow host equivalence in AGF-06 (D2). |

## Receipt (2026-12-05)

A4-G01 source/offline PASS: `pnpm --filter @offscreen/agents build`, `typecheck`, `test` 97/97 (62 existing, 35 new); `turn-closure` over the final ./turn barrel PASS; fixed research scenario `RESEARCH_SCENARIO` in `test/fixtures/scripted-ports.mjs` for AGF-06 D2. Not run: Workflow bundle, native, independent source review.
