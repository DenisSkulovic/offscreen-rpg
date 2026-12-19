# SPR-05 T04 | progress

## Done
1. ebb90eff8: importers moved to renewed entries. Legacy pieces still in use moved into `src/renewal/schemas` (catalogue, problem, deployment, inspection config, writer routes); `STEP_DEADLINE_MS`, composition and error classes exported from `./worker`; root entry is `createStoryPlay` + `STORY_PLAY_REFUSALS` (+ types). `AuditUnavailable` branch dropped (renewed inspection never throws it); `PlayerStreamLimitError` replaced by `SubscriptionLimitReached`; Worker host's `ActivityReport` is a local type (the role ignores it).
2. Legacy `src/` (except `src/renewal`, `src/db/tables/{columns,index}.ts`), `test/unit`, `test/integration`, legacy fixtures and legacy exports/scripts deleted. `test/fixtures/rows.ts` cut to the helpers the spec uses; its `seedStory` now only creates a Stories story (content.integration: NOT RUN, needs the database).

## Not done
3. Move `src/renewal/*` up; export map to the six entries (`.`, `./db`, `./inspection`, `./schemas`, `./worker`, `./workflows`; `./workflows` entry needs `worker/workflows.ts` as its file); spec loaders and `target.ts` paths; importers renamed from `/renewal`, `/renewal/inspection`, `/renewal/schemas`. SP-150 export-map test fails until then.
4. Migration `0023_story_play_legacy_drop.sql` (tables: story_play_admission, story_play_attempt, story_play_command, story_publication, story_publication_document, story_publication_at_hand, working_set, working_file, working_receipt, story_play_working_revision, story_retained_draft, story_play_step, story_play_tool_effect, story_play_content, story_diagnostic_designation, story_diagnostic_access); registry in `tools/db-migrations/src/registry/story-play.ts` and checks; D5 condition in header.
5. `pnpm repo:footprint`.

## Stops / findings
- Retained legacy schemas had no renewed counterpart (moved, not rebuilt).
- Other packages may still reference legacy tables or Models paths only legacy used: not yet grepped.
- Knip and `check:structure` not run after step 2.
