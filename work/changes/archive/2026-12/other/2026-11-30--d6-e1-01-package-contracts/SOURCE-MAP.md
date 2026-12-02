# D6-E1-01 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: none; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `packages/domain/story-execution/package.json`; `packages/domain/story-execution/tsconfig.json`; `packages/domain/story-execution/src/contracts/index.ts`; `packages/domain/story-execution/src/persistence/index.ts`; `packages/domain/story-execution/src/server/index.ts`; `pnpm-lock.yaml`; `packages/domain/story-execution/src/contracts/identity.ts`; `packages/domain/story-execution/src/contracts/tuples.ts`; `packages/domain/story-execution/src/server/codec.ts`; `packages/domain/story-execution/test/contracts.test.mjs` |
| Applicable actual or predecessor anchors | packages/domain/storyteller-developer/package.json; packages/domain/storyteller-developer/tsconfig.json; pnpm-workspace.yaml; CONSTRUCTION §1 package paragraph; CONTRACT §2; CONSTRUCTION §1 identity/tuple paragraph; CONSTRUCTION §1 codec paragraph; packages/domain/storyteller-developer/src/client-primitives.ts::isRunId |
| Shared writer/compatibility | Package manifest and pnpm-lock.yaml; serialize lockfile writer. |
| Outcome | Portable identity/tuple codecs and exact canonical commitments. |

Source and downstream proof are distinct: A1 portable focused package tests at T03. Final import/bundle closure at 16; native v7 SQL roundtrip A2 and actual context A6 downstream. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
