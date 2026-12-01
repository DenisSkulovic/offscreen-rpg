# PX-E1-06 | proof assignments

**Status:** NOT RUN. P3/P4: exact transport refusal and frozen retry, independent receipt custody; joint parent test 09 mandatory. No standalone main join.

- T01: From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/use-resolution-resource-gate.test.tsx src/features/play/resolution-recovery.test.tsx`.
- T02: From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/api/use-campaign-command.test.tsx`.
- T03: From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/campaign-settings.test.tsx src/features/play/use-control-resource-gate.test.tsx`.
- T04: From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/ui/campaign-play.test.tsx src/features/play/model/use-offer-path.test.tsx src/features/play/ui/campaign-offer-presentation.test.tsx`.

Focused receipts are source evidence, not owner acceptance. 10 owns joint P1–P6 and actual built/disposable proof; authorization separate. Do not run broad joint suites in each child. Report exact SHA, command, status and any skipped prerequisite. No false PASS.
