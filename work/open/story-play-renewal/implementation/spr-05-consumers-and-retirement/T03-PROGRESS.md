# SPR-05 T03 progress

Branch `change/spr-04-spr05-t03`. Library built and verified; workbench rebuilt at the scope inspection exposes. Verification: both packages typecheck, unit suites (library 19 pass, workbench 28 pass, 2 todo), eslint, prettier and `pnpm check:structure` PASS. Browser journeys NOT RUN.

## Built

- Story Play `./renewal/schemas` (new package entry): `passageSummaryPageSchema`, `libraryPageSchema`, `libraryDocumentSchema`, `libraryHistorySchema`, `inspectionStepsSchema`. T02 may need `passageSummaryPageSchema`; one definition, no duplicate.
- `library-web`: the archive reads `GET /stories/:id/passages` (newest first), `/passages/:n/library`, `/:documentId?versionId`, `/:documentId/history`. A "publication" is now a passage number (`?passage=`, `document`, `version`); the history is oldest-first, shown newest first, with its passage.
- `story-workbench-web`: one read, `GET /api/dev/stories/:storyId/steps` (the `Inspection.listSteps` result), polled 2 s while the latest attempt moves, else 15 s, backing off to 30 s, plus a Steps panel (attempt picker, state, exact expense, model calls, tool calls) and a Documents panel (published paths, workspace revisions). Removed: agent panel, timeline, usage view, context view, preview pane, attempt selector, document panel, coverage label, event stream hook, tabs.

## Reported (not added)

1. **Route not in the HTTP contract.** The EPIC table has no development inspection route, no capability route. The workbench assumes `GET /api/dev/stories/:storyId/steps` returning the `listSteps` array, and keeps `GET /api/dev/capabilities` (`{ inspect: boolean }`, SWB-1). T01 must serve both or name others.
2. **Requirement text now stale (owner/tech lead to rewrite before acceptance).** LW-1 to LW-4, LW-7, LW-13, LW-16 speak of publications and paged versions: the renewed reads address a passage and return a version list unpaged. LW-5 (media type): the read carries none; the screen uses the `.md` path suffix. LW-6 (spoiler reveal): not exposed, still not built. LW-5 `start` parts: gone, a document is one read.
3. **Workbench statements inspection no longer supports**, each needs its requirement kept or retired:
   - SWB-7, SWB-8, SWB-10 (event stream, silence, provisional preview): inspection has `preview(attemptId)` but no route; the panel says the preview is unavailable.
   - SWB-11 held reason and failure code; SWB-12 coverage labels (not recorded, truncated, partial); SWB-13 synthetic label for scripted amounts and per-dispatch expense; SWB-15 withheld bodies and diffs with reason; the configuration (context) view; publication-change pages. None is in `InspectionStep`.
   - SWB-24/25 public surface unchanged. SWB-19 (heading order) and SWB-21 hold at unit level.
4. A history version whose edition precedes every passage reports `passage: 0` (`readLibraryHistory`); the address rejects passage 0. Story Play should state what that case means.
