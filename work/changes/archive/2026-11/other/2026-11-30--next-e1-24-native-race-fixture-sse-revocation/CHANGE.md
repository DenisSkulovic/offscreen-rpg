# NEXT-E1-24 | Native command-race fixture and SSE revocation correction

**State:** Done (source) 2026-11-30 on `implementation/nextjs-foundation`; API build, story-update-hub unit file and api-integration build PASS; native qualification NOT RUN. **Base:** `9d480257dd850d8de2e3acb61bd9d8ac8351530a`. Worktree `change/next-e1-24-native-race-fixture-sse-revocation`. [Group](../../../../../designs/archive/nextjs-foundation/implementation-record/README.md). Owner-assigned correction; no Docker, Kubernetes, DB reset, install, native run or provider call.

## Observed native failures (input)

Full web-e1 suite 194.9s, 19 test nodes: 12 passed, 7 failed including parent groups. Four failed leaves: D1, D2 and D3 (obsolete `Create from scratch` selector; `/stories/new` renders `StoryLaunchForm`, not `DraftEditor`) and E2 (stream stayed open after actual session invalidation). Q1 historical API PASS.

## Corrections

1. **SSE production defect** (`apps/api/src/modules/stories/story-update-hub.ts`, `subscribe`): the denied-authorization branch completed only the story-update subject; `merge(subject, heartbeats)` stayed live because the heartbeat interval kept running. Denial now signals the per-stream `stop` notifier and `takeUntil(stop)` sits at the merged subscription boundary. Heartbeat cadence, pending-authorization tracking, `hubShutdown`, stream limits and LISTEN reconnect custody are unchanged.
2. **D1–D3 preparation** (`tools/api-integration/test/web-e1-qualification.integration.ts`): `startScriptedStory` now uses the actual guarded v1 routes (draft PUT rev 0, opening PUT rev 1, `createScriptedOpenings(database).complete`, latest opening, story start rev 1) and navigates to `/play/:id`. Expected title and choice come from `scriptedOpeningPresentation`. No product UI, wizard helper or timeout change.
3. **D2** asserts HTTP 202, pending receipt and generation, receipt digest equal to the canonical digest of the exact browser body, one persisted operation, frozen replay creates none, then settles through `createScriptedContinuations(database).complete(generationId)` and verifies receipt `settled` and the revision 2 snapshot. Admission and browser-continuation qualification only; no Temporal.
4. **D3** oracle: captures the original envelope from the real viewer/story key, waits for owner-change handling (private choice control hidden), seeds a distinct valid newer envelope at the same key (fresh operationId and endpoint, later createdAt), releases the retained response and asserts the newer value is byte-for-byte unchanged. Values are never printed.
5. **E2** oracle: after actual session invalidation the original cookie receives 401 with no owner tag from guarded bootstrap, then the existing 30s SSE read must settle `closed`.
