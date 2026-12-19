# SPR-05 T05 progress

Branch `change/spr-05-t05`. The scenarios were written without a running stack: NOT RUN. The coordinator runs them.

## Browser scenarios (`apps/web/e2e`)

- `first-story/one-word-story.spec.ts`: `BAH` as the whole prompt, start status at `/stories/starts/<clientKey>`, Open, passage 1, one choice, passage 2, Journal shows passage 1 exactly.
- `first-story/prepared-play.spec.ts`: Play on the prepared experience with nothing to fill in, status, Open; a start whose answer was lost is recovered from the server.
- `first-story/long-callback.spec.ts`: the Journal shows the earlier passage exactly as published. A 200-passage story and the recall by research are not played through the scripted stack (the Story Play suites own them).
- `fixtures/first-story.ts`: `writePrompt`, `choosePrepared`, `startButton`, `openLink`, `startAndOpen`, `startPosts` (POST `/api/stories`).
- Deleted: the quote and launch specs (`boundaries-and-quotes`, `launch-recovery`, `prepared-launch`, `vertical-journey`), the workbench specs on the retired panels (`workbench/access.spec.ts` now holds the access rule only), the launch lock-hold gate. The faults, a11y, library, live and deployment-gating specs follow the renewed start and routes.
- Funding-blocked `test.fixme` cases are unchanged.

Run (one at a time, local stack, scripted): `cd apps/web && pnpm test:e2e first-story --workers=1`; the workbench specs also need `OFFSCREEN_E2E_PROFILE=workbench`.

## Verification

Typecheck `apps/web` (includes `e2e`), eslint and prettier on changed files: PASS.

## Documentation

Story Play README source map rewritten for the `src/` layout (its later sections still describe retired launch, quote and digest behavior and were not reviewed: open). Runtime views `starting-a-story` and `continuing-a-story` rewritten to the built flow, their _Target_ notes removed. ENGINEERING trace link points at `test/spec/integration/continuing.integration.ts`. `(not built)` removed from SP-150 and SPW-7 (both tested). Left as not built: SPW-1 (title), SPW-18, SPW-19, SPW-21, SPW-38, SPW-39, STW-10, STW-35 to STW-38, LW-5, LW-6, SWB-19, API-31 etc. (not rechecked against code).

## Knip (Story Play)

Removed from `packages/domain/story-play/package.json`: `@temporalio/common`, `@ai-sdk/otel`, `@arizeai/openinference-vercel`, `@offscreen/temporal-payloads`, `@opentelemetry/{context-async-hooks,core,resources,sdk-trace-base}`, `@temporalio/interceptors-opentelemetry-v2`, `ai` (no import anywhere in the package, spec harness or `test/spec`). Lockfile updated by pnpm.
Deleted: `recordNotInvoked`, `MODEL_CALL_STATES`, `Admission`, `cText`, the `ModelCallUnacknowledged` import. Export removed (used locally): `publishSealed`, `AttemptRun`, `PublishRetry`, `creationRefusal`, `modesOf`, `NOTICE_PATTERN`, `SUBSCRIPTION_LIMITS`, `recover`, `ExecutionState`, `LibraryScope`, `Db`, web `isResolved`, `Passage`; e2e `LONG_PREMISE` deleted, `newStoryPath`, `showCost` unexported.
Kept: `src/inspection/` (`DIFF_MAX_LINES`, `PREVIEW_PATTERN`, `ContentState`, `Coverage`) belong to the parallel lane.
