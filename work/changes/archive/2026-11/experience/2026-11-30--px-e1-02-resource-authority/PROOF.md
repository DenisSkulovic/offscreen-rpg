# PX-E1-02 | proof assignments

**Status:** NOT RUN. P3/P4: mandatory locked TanStack Query execution; gate stays closed until current exact committed GET; 06/07/09 own actual consumer gates. No production join independently.

- T01: From repository root: `pnpm --filter @offscreen/web exec vitest run src/shared/api/story-snapshot-write.test.ts`.
- T02: From repository root: `pnpm --filter @offscreen/web exec vitest run src/shared/api/story-snapshot-query.test.ts`.
- T03: From repository root: `pnpm --filter @offscreen/web exec vitest run src/shared/api/resource-history-query.test.ts`.
- T04: From repository root: `pnpm --filter @offscreen/web exec vitest run src/shared/api/resource-read-authority.test.ts src/shared/api/story-snapshot-write.test.ts src/shared/api/story-snapshot-query.test.ts src/shared/api/resource-history-query.test.ts`.

Focused receipts are source evidence, not owner acceptance. 10 owns joint P1–P6 and actual built/disposable proof; authorization separate. Do not run broad joint suites in each child. Report exact SHA, command, status and any skipped prerequisite. No false PASS.

Checkpoint exact passage eligibility is mandatory at query and restoration commit; wrong passage at same sequence and stale selection generation must leave latch closed, independently of renderer.
