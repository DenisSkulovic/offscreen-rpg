# LIB-E1-R06 | PARKED 2026-12-01 (IMPLEMENTED PARTIAL — NOT JOINED)

Branch `change/lib-e1-r06-row-accounting`, worktree `/home/dskul/projects/offscreen-rpg-lib-e1-r06`, baseline `3e68bf05d` (R05 joined). Owner asked to park; the T04 worker was stopped mid-edit. This Change is NOT joined and its packet stays open; do not archive.

| Task | State |
| --- | --- |
| T01 `src/internal/row-accounting.ts` codec + cap registry + column-inventory test | DONE (accepted at 379/379) |
| T02 mutation/seal/passage max-shape prechecks (`row-shapes.ts`) + insert/update re-validation | DONE (accepted at 389/389). Revise-kind precheck uses bounded placeholders (1024-char path/title), not retained prior values |
| T03 opening/reference/budget capacity | DONE (accepted at 399/399). NOT wrapped: `verifyOpeningOperationCharge` charge row; withdraw/revoke release/grant updates; admission-time inserts of opening/reference root/slot/version/attachment/grant/release rows (pre-origin max-shape precheck only); reference successor `memberCount` is a MAX_INT placeholder |
| T04 fixture accounting (`test/fixtures/row-accounting.ts`, `test/row-accounting-fixtures.test.mjs`) + production follow-up wrappers | IN PROGRESS, unreviewed: worker was stopped before reporting. Files edited include test/fixtures/{admission,lifecycle,mission,publication}.ts |

**Last observed gate (parking, unreviewed T04 edits):** `build:fixtures` and `typecheck` pass; `node --test test/*.test.mjs` 416/417 — ONE FAILURE: `opening admission calls verifyOpening before inserts and reserveCapacity inside the same tx before running` (test/fixture-lifecycle.test.mjs). Likely the T04 fixture row-accounting check added to the opening-admission path breaks the recording stub (an unexpected statement or row shape). Not diagnosed.

**Resume:** (1) diagnose that one test (fixtures/lifecycle.ts opening admission vs the stub in fixture-lifecycle.test.mjs); (2) verify T04 against packet T04: fixture caps (singleton 4 KiB; owner/permission/scene 16 KiB; intent 2 MiB; campaign/operation 64 KiB; invocation 4 KiB; consultation 16 KiB; body 512 KiB; result 32 KiB), registry vs fixture Drizzle declarations, check before EVERY fixture insert/update, regression list (cap/cap+1, combined-over-cap, duplicate payload, NUL vs `\u0000`, astral, bigint, two-attempt shape, passage-inclusive root, zero-unallocated settlement, failed keys keep occupying capacity); (3) the production follow-up wrappers above or list NOT done; (4) final `pnpm --filter @offscreen/library run build:fixtures`, `test`, `typecheck`; (5) PROOF.md, archive, README row, join via `change-lifecycle.mjs integrate` (leaf `2026-12-01--lib-e1-r06-row-accounting`), retire, publish target.

**Not runtime-proven for R06 overall:** real SQL row readback, storage growth, quota races, reserved settlement with zero unallocated capacity (native LIB-A6/A7).
