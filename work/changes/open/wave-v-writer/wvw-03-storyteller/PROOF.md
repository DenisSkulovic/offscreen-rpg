# WVW-03 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test (STO-Q1 offline with `InMemoryBlobStore`); `pnpm repo:module-graph:test`; module-graph shows no new violation; lint on the touched configuration; db-migrations and db tests |
| STO-Q1 native | Group acceptance | The same digest gives the same tree and bytes through `PostgresBlobStore`; `skill`/`skill_read` read only the pinned version |
| STO-Q2 native | Same | STO E1 §9 profile invariants; receipt recovery before the stale-revision refusal, never before authorization; OWNER or built-in selection only; immutable revision skill rows |
