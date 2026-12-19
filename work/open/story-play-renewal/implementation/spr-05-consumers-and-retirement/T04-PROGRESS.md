# SPR-05 T04 | progress

## Done

1. ebb90eff8: importers moved to renewed entries. Legacy pieces still in use moved into `src/renewal/schemas` (catalogue, problem, deployment, inspection config, writer routes); `STEP_DEADLINE_MS`, composition and error classes exported from `./worker`; root entry is `createStoryPlay` + `STORY_PLAY_REFUSALS` (+ types). `AuditUnavailable` branch dropped (renewed inspection never throws it); `PlayerStreamLimitError` replaced by `SubscriptionLimitReached`; Worker host's `ActivityReport` is a local type (the role ignores it).
2. Legacy `src/` (except `src/renewal`, `src/db/tables/{columns,index}.ts`), `test/unit`, `test/integration`, legacy fixtures and legacy exports/scripts deleted. `test/fixtures/rows.ts` cut to the helpers the spec uses; its `seedStory` now only creates a Stories story (content.integration: NOT RUN, needs the database).

3. de9fcde8d: `src/renewal/*` moved up; export map is the six entries; root exports `createStoryPlay`, `STORY_PLAY_REFUSALS`, the three errors and `composeStoryPlayConfig` (coordinator decision; `surface.test.ts` updated); `./worker` keeps `composeAttemptDeps`, `providerRouting`, `STEP_DEADLINE_MS`. `audit_unavailable` removed from the API refusal table. `test:spec` unit: 36 pass incl. SP-150. `check:structure` PASS after `--prune`.
4. Migration `0023_story_play_legacy_drop.sql` (16 tables), registry and registry test trimmed. No foreign key from any other table into the dropped set; no other package reads them. `check:history` and `check:schema` PASS. Models: no path found that only legacy used (NOT searched exhaustively; Knip lists leads).
5. `pnpm repo:footprint --base 9037f4803` (whole branch, includes T01-T03 and the renewal): code and config +27813/-30398 (net -2585); tests +13971/-45581 (net -31610); docs net +61; generated net -502; work records +1454. Story Play code net -15997, tests net -28301.

## Open

- Knip: unused exports in Story Play (e.g. `publishSealed`, `recover`, `modesOf`, `NOTICE_PATTERN`) and unused devDependencies (`@ai-sdk/otel`, `@arizeai/openinference-vercel`, `@opentelemetry/*`, `ai`, `@temporalio/*`, `@offscreen/temporal-payloads`); not changed (leads, some used by spec tests/harness).
- `tools/db-migrations` journal-digest and baseline tests pin the 0016 journal and failed before T04.
- API database-free tests and database suites NOT RUN after the moves; `content.integration` seed NOT RUN.
