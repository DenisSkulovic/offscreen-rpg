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

Story Play README rewritten to the built system: source map, request-to-passage flow, interruptions, inspection, public imports, codec saturation; the retired composition-digest, launch and quote, diagnostics and gap lists are deleted. Runtime views `starting-a-story` and `continuing-a-story` rewritten to the built flow, their _Target_ notes removed. ENGINEERING trace link points at `test/spec/integration/continuing.integration.ts`. `(not built)` removed from SP-150 and SPW-7 (both tested). `(not built)` also removed from SPW-21 (the story view reports `live_writing_unavailable`, `writer_busy` and `daily_steps_used_up` with `until`; `now-screen.test.tsx` SPW-21 cases pass). Rechecked and kept: SPW-1 (no test shows a passage title; the publication's title is unread), SPW-18 and SPW-39 (`it.todo`), SPW-19 (the story view has no uncertain-charge field), SPW-38 (option buttons restyled locally), STW-10 and STW-35 to STW-37 (`it.todo` or no route), STW-38 (no ending), LW-5 (renders by path suffix, not media type), LW-6 (`it.todo`), SWB-19 (unit test covers the heading outline only; the focus half has no test), API-31 (the controller mints no command identity and signs no quote, but its API-31 tests are database integration cases, NOT RUN: remove the marker once they pass).

## Knip (Story Play)

Removed from `packages/domain/story-play/package.json`: `@temporalio/common`, `@ai-sdk/otel`, `@arizeai/openinference-vercel`, `@offscreen/temporal-payloads`, `@opentelemetry/{context-async-hooks,core,resources,sdk-trace-base}`, `@temporalio/interceptors-opentelemetry-v2`, `ai` (no import anywhere in the package, spec harness or `test/spec`). Lockfile updated by pnpm.
Deleted: `recordNotInvoked`, `MODEL_CALL_STATES`, `Admission`, `cText`, the `ModelCallUnacknowledged` import. Export removed (used locally): `publishSealed`, `AttemptRun`, `PublishRetry`, `creationRefusal`, `modesOf`, `NOTICE_PATTERN`, `SUBSCRIPTION_LIMITS`, `recover`, `ExecutionState`, `LibraryScope`, `Db`, web `isResolved`, `Passage`; e2e `LONG_PREMISE` deleted, `newStoryPath`, `showCost` unexported.
Kept: `src/inspection/` (`DIFF_MAX_LINES`, `PREVIEW_PATTERN`, `ContentState`, `Coverage`) belong to the parallel lane.

## Records for the coordinator

- **Restricted-import control.** The `settleAttempt` rule in `eslint.config.mjs` allows only `writing/steps/settle.ts`, a file that no longer exists (the importer is `src/model-call/settle.ts`), so `eslint src` in Story Play fails there. It is a quality control and was left unchanged; it needs a tooling issue.
- **`long-callback` evidence owed.** The spec proves only that a chosen option leads to passage 2 and the Journal shows passage 1 exactly as published. It does not prove the scenario's 200-passage story, nor that the Storyteller recalled the promise's exact words by searching the Library and reading the original passage, nor pairing it with current truth. That needs scripted evidence: a Storyteller script that searches for the promise's words and reads the original passage, run against a story of over 200 passages.
- **Seeding a long story is not cheap.** The e2e stack has no seam that publishes passages without a funded writer step; seeding would write passage, edition and Library rows through Story Play's `publish-proposal` inside a purpose-built harness, which is a Story Play or harness change, not a fixture. Not built.
