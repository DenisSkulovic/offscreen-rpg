# PX-E1-05 | proof assignments

**Status:** NOT RUN. P1/P3/P5: actual route and list fixture; 10 builds real Next and checks 150 rows, no prefetch/fanout.

- T01: From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/stories/library/live-story-list.test.tsx src/features/stories/library/draft-list.test.tsx`.
- T02: From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/stories/library/player-story-library.test.tsx`.
- T03: From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/stories/canonical-story-creation.test.ts src/features/platform-entry/platform-entry-journey.test.tsx`.

Focused receipts are source evidence, not owner acceptance. 10 owns joint P1–P6 and actual built/disposable proof; authorization separate. Do not run broad joint suites in each child. Report exact SHA, command, status and any skipped prerequisite. No false PASS.
