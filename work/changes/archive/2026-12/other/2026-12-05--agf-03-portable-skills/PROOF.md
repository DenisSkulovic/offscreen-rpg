# AGF-03 | Proof schedule

All NOT RUN at planning.

| Gate | Indispensable before | Content |
| --- | --- | --- |
| A3-G00 | Readiness submission | AGF-02 joined. `yaml@2.9.1` present (`a9805fd50`). Frozen lockfile install passes. |
| A3-G01 source/offline | Join | TASKS commands. `turn-closure` still excludes `skills/`. |
| Design | E1-A acceptance | Skill-bearing joint routes in AGF-05 |

## Receipt (2026-12-05)

A3-G01 source/offline PASS: `pnpm --filter @offscreen/agents build`, `typecheck`, `test` 78/78 (62 existing, 16 new); fixtures byte-identical to the dossier specimens (`diff -r`); `git diff --check` clean. Not run: native, Workflow bundle, independent source review.
