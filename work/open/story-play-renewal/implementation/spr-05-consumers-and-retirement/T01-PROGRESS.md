# SPR-05 T01 | progress

Branch `change/spr-04-spr05-t01`. Typecheck of Story Play, `apps/api` and `apps/worker`: PASS. Unit tests, integration and `check:structure` for the step below: see the last section.

## Built

- Story Play `src/renewal/compose.ts` (exported by the new temporary `./renewal` entry): `composeStoryPlayConfig` (the apps' settings become `StoryPlayConfig`: policy from the route caps, modes from the routes), `composeAttemptDeps` (per mode: invoker, route `{source: 'llm', provider, item}`, quote from the route's unit prices, `orientation` from Storyteller's `composeOrientation` with `stepContext`), `providerRouting`, `writerRoutesSchema` (the `WRITER_ROUTES` shape the renewed package needs; extra keys of the existing JSON are ignored).
- `package.json` exports: `./renewal`, `./renewal/inspection` (temporary until T04 moves `src/renewal` up).
- API: one `StoryPlayController` (all contract routes, SSE events with session recheck), `story-play.providers.ts` carries `storyPlay`; `createStoryRuntime` builds it with the database (server.ts opens the database first). Refusal table replaced by the contract table (`until`, `maximum` in the body, `Retry-After` from `until`, `writer_busy` 5 s); old quote, launch, receipt and composer codes removed. Old controllers, `stories.controller` (home), the whole `story-archive` module and `STORY_QUOTE_*` settings deleted. Operation trace names are `story.start`, `story.choose`, `story.retry`.
- Worker: role registers `attemptWorkflowsPath` and `createAttemptActivities` with the composed deps; `WRITER_ROUTES` parsed with the renewed schema; authority and policies removed from its config.

## Not built

- API tests rewritten to the contract (`http-contract`, `first-story-http`, `dev-stories`, `events-missing-response`), deletion of old route tests (`story-routes`, `story-archive`, `story-play-providers`, `story-runtime`, `live-admission-refusal`, parts of `operation-trace`, `request-*`), `tools/api-integration` journey: NOT DONE. Existing API and Worker unit tests that touch the old surface fail to compile or run until rewritten.
- `dev-stories` routes still use the legacy inspection (`readWorkbench`, dev stream); they need `createInspection` (`listSteps`, `preview`).
- Worker: recovery schedule (waits for the SPR-04 T04 recovery), the generation lookup, agent tracing and the preview sink are not wired; the role ignores the old activity report.
- `host.ts` still imports the legacy `ActivityReport` type.

## Findings

1. Cross-process notices: `notify` publishes `story:<id>:hint` to Redis, but nothing in Story Play delivers a Worker's notice to the API's subscribers (`createSubscriptions.announce` is not reachable, and the cache subscriber has no pattern subscription). Progress then reaches a reader only through the 15 s recheck. Story Play needs an incoming-notice entry (SP-180/SP-100).
2. The Worker now needs `STARTER_CONTENT_DIR` (the `StoryPlayConfig.release` is required); infra and WRK requirements must name it, or `release` must become optional for the Worker.
3. Scripted mode: `modes` are the modes with a route; a scripted route is quoted at wire bytes, a live one at `maxInputTokensPerStep`.
4. Legacy imports left for T04: `offscreenDeploymentSchema` (`.`), `WRITER_EXECUTION` (`./execution`), `PlayerStreamLimitError`/`AuditUnavailable` (dev routes).
5. Step policy work limits (40 steps, 80 tool calls, 200000 tokens, 5 min) are placeholders in `compose.ts`; no requirement states them yet.

## Step log

1. Structure: library routes moved to `story-library.controller.ts` (one `@Param` locator object), shared refusal mapping and query schemas in `story-play.http.ts`; controller 234 lines. `check:structure` PASS, eslint clean.
2. Contract: the code already sent `status`, `code`, `requestId` and `until`/`maximum` and a bare `message` `{ storyId }` event; the EPIC HTTP contract now says so (no code change needed).
3. API tests rewritten to the contract (`http-contract`, `events-missing-response`, `operation-trace`, `problem-details`, `public-surface`, `request-route`, `request-trace`); old route tests, the launch body parser and `launch-body`/`legacy-document-modes` tests deleted; the telemetry route list names the contract routes. All database-free API test files pass. `first-story-http.test.mjs` (integration, database + Temporal) is NOT rewritten and not run.
4. `dev-stories`: one `DevInspectionController` over `createInspection`: `GET /dev/capabilities` (`{ inspect }`), `GET /dev/stories/:storyId/steps`, SSE `GET /dev/stories/:storyId/attempts/:attemptId/preview` (`message` events `{ text }`). Old workbench, events and capability code and the preview Redis subscriber in the runtime are gone; `readPreviewSubscriberUrl` remains (launcher test, `main.ts` refusal) until T04. The preview hub is in-process: Worker previews do not reach the API (Worker preview sink not wired).
5. Notices: change/spr-04-attempt merged; the runtime calls `receiveNotices(subscriber)` after `connect()` and releases it before `subscriber.close()`.
6. Journey `tools/api-integration/test/story-journey.integration.ts` (start, replay, passage 1, choose, passage 2; env `API_ORIGIN`, `API_COOKIE`, `API_OWNER_TAG`, `STARTER_PIN`); typecheck and eslint PASS, NOT RUN.

## Open for the coordinator

- Start-offer route `GET /stories/start-offer?mode=`, the profile catalogue `headRevision`, and `startStateSchema` answers need Story Play changes that live on change/spr-04-spr05-t02; NOT built here (they will not typecheck before that merge).
- `first-story-http` rewrite; `eslint-suppressions.json` pruned.

## Step log, continued

7. `GET /stories/start-offer?mode=` (400 `invalid_input`, 422 `mode_unavailable`); `POST /stories` answers the start state (`readStart` by the body's client key, admitted and replayed alike); `GET /stories/starts/:clientKey` unchanged. The selectable catalogue already passes `headRevision` (Storyteller's list and `catalogueProfilesSchema` carry it). Tests: `story-start-http`.
8. T03 merged. Dev routes: `GET /dev/stories/:storyId/passages/:number/changes?cursor=` (`listChanges`) and one SSE `GET /dev/stories/:storyId/events?owner=&attempt=` (`ready` with the owner tag, `changed`, `heartbeat` every 15 s, `preview {attemptId,from,to,text}` for the named attempt, `preview-unavailable` when that preview is refused). The per-attempt preview route is deleted. Story Play: `StoryPlayConfig.changes` (the change hub) is announced from the local notify path and the notice path, `announceAll` on reconnect; the runtime composes it. `steps` returns `listSteps` unchanged (the `inspectionStepsSchema` check is not asserted in the API; NOT RUN).
9. Defect fixed: both event streams sat in controllers with the class-level header guard, which `EventSource` cannot satisfy. They are now `StoryEventsController` and `DevEventsController` (query guard only).
10. `first-story-http.test.mjs` deleted (it ran the legacy launch, quote and decision routes on the legacy harness). What it alone proved and is no longer covered over HTTP with the database: owner-tag refusals admit nothing; reads concealed from non-members; a view concurrent with a membership write still answers; stream `ready` first, owner query, per-user cap; a revoked member loses story, reads and stream; lost-response replay and conflict over HTTP. The journey covers start, replay, passages and choice only. Story Play's spec integration covers membership concealment and replay below HTTP (NOT RUN, database). These need an HTTP-level integration test on the renewed routes, not written.
