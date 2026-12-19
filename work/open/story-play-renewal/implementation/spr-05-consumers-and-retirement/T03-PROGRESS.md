# SPR-05 T03 progress

Branch `change/spr-04-spr05-t03`. Library built and verified; workbench rebuilt at the scope inspection exposes. Verification: both packages typecheck, unit suites (library 19 pass, workbench 28 pass, 2 todo), eslint, prettier and `pnpm check:structure` PASS. Browser journeys NOT RUN.

## Built

- Story Play `./renewal/schemas` (new package entry): `passageSummaryPageSchema`, `libraryPageSchema`, `libraryDocumentSchema`, `libraryHistorySchema`, `inspectionStepsSchema`. T02 may need `passageSummaryPageSchema`; one definition, no duplicate.
- `library-web`: the archive reads `GET /stories/:id/passages` (newest first), `/passages/:n/library`, `/:documentId?versionId`, `/:documentId/history`. A "publication" is now a passage number (`?passage=`, `document`, `version`); the history is oldest-first, shown newest first, with its passage.
- `story-workbench-web`: one read, `GET /api/dev/stories/:storyId/steps` (the `Inspection.listSteps` result), polled 2 s while the latest attempt moves, else 15 s, backing off to 30 s, plus a Steps panel (attempt picker, state, exact expense, model calls, tool calls) and a Documents panel (published paths, workspace revisions). Removed: agent panel, timeline, usage view, context view, preview pane, attempt selector, document panel, coverage label, event stream hook, tabs.

## Provider changes (Story Play inspection, SP-144 to SP-149, for SWB-7 to SWB-15)

`listSteps` now reports per step the mode, the captured configuration and the published passage; per attempt the failure reason, call and tool-call coverage and each text's `present`/`erased`/`corrupt` state; per workspace revision its line difference. New: `listChanges(developer, storyId, passage, cursor?)` (Document Collections edition changes, ids and paths only), `events(developer, storyId, signal)` (`ready`, then `changed` per committed change, audited per event), preview batches `{from, to, text}` (SP-149). `createChangeHub()` is new: composition must call `hub.announce(storyId)` from Story Play's notice path and `announceAll()` on a reconnect, and pass the hub as `InspectionConfig.changes`. Schemas in `./renewal/schemas`: `inspectionStepsSchema`, `publishedChangesSchema`, `inspectionFrameSchema`. DB integration of these reads is NOT RUN (Docker); unit suite `test/spec/unit/inspection-feeds.test.ts` PASS.

## Dev routes the API must serve (`/api/dev`, all development only, owner tag header as for player reads)

| Route                                                       | Method     | Body                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/dev/capabilities`                                 | served     | `{ inspect: boolean }` (SWB-1)                                                                                                                                                                                                                        |
| `GET /api/dev/stories/:storyId/steps`                       | served     | `listSteps` array (`inspectionStepsSchema`)                                                                                                                                                                                                           |
| `GET /api/dev/stories/:storyId/passages/:n/changes?cursor=` | **needed** | `listChanges` (`publishedChangesSchema`)                                                                                                                                                                                                              |
| `GET /api/dev/stories/:storyId/events?owner=` (SSE)         | **needed** | frames per `inspectionFrameSchema`: first `ready {owner: <owner tag>, storyId}`, `changed` per `events()` item, `heartbeat` while idle, `preview {attemptId, from, to, text}` from `preview()` batches, `preview-unavailable` where the host has none |

The served per-attempt preview route (`.../attempts/:attemptId/preview`, `{ text }` messages) lacks the piece numbers SWB-10 needs: it should carry the `{from, to, text}` of `PreviewBatch` (the workbench reads previews from the events stream above instead). Refusal of any route: 404 with the same body (SWB-2).

## Reported

1. LW-1 to LW-4, LW-7, LW-13, LW-16 are rewritten in place to passages and version ids; LW-5 (no media type: `.md` path suffix) and LW-6 (no spoiler reveal) stay stated gaps. The address accepts passage 0 (SP-96: a version before the first passage).
2. Held attempts carry no recorded reason (SP-144); the workbench says so.
3. SWB-7: `ready` carries the owner tag only because the API adds it; Story Play's `ready` names the developer id.
4. SWB-19 (heading order in the embedded layout) and SWB-21 hold at unit level only; browser journeys NOT RUN.
