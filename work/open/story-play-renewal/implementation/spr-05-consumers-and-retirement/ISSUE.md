# SPR-05 | Consumers on the new surface, retirement of the old one, scripted acceptance

**State:** Done
Joined the renewal, merged to `main` in `e6c836bb8`; epic acceptance (built-result review, scripted journeys) pending.

Part of [SPR-E1](../EPIC.md). **Kind:** requirements change, baselined.

**Outcome:** the API, the Worker and the web packages run on the new Story Play surface; the legacy source, tests, tables, routes, refusal codes and exports are gone; the API journey and the three scripted browser scenarios pass.

**Requires:** SPR-03 and SPR-04 joined.

**Requirements:** [API](../../../../../apps/api/REQUIREMENTS.md) API-27, API-31 to API-34, API-42; [Worker](../../../../../apps/worker/REQUIREMENTS.md); [story-play-web](../../../../../packages/web/story-play/REQUIREMENTS.md) SPW-1 to SPW-44; [stories-web](../../../../../packages/web/stories/REQUIREMENTS.md) STW-14 to STW-41; the [story-workbench](../../../../../packages/web/story-workbench/REQUIREMENTS.md) and [library](../../../../../packages/web/library/REQUIREMENTS.md) sets where they consume Story Play; Story Play SP-150; the [HTTP contract](../EPIC.md#http-contract); scenarios [one-word story](../../../../../docs/product/scenarios/one-word-story.md), [prepared play](../../../../../docs/product/scenarios/prepared-play.md), [long callback](../../../../../docs/product/scenarios/long-callback.md).

**Mechanism map:**

| Mechanism                                                                                                       | Disposition                                                                                                         |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| API modules `story-play`, `story-archive`, `dev-stories`, `bootstrap/story-runtime.ts`, `http/refusal-codes.ts` | **Modify:** thin routes over `StoryPlay` and `Inspection`; quote, launch, operation and receipt routes and codes go |
| Worker role `apps/worker/src/roles/story-play.ts`                                                               | **Modify:** register the new workflows and `createStoryPlayWorker`, and the recovery schedule                       |
| `packages/web/stories` (start, launch status, quotes)                                                           | **Modify:** start with the echoed maximum and client key; start state by client key; quote and launch code goes     |
| `packages/web/story-play` (now screen, history, commands, progress)                                             | **Modify:** the echoed-maximum command record, the opening state, the new states                                    |
| `packages/web/story-workbench`, `packages/web/library`                                                          | **Modify:** read the new inspection and Library reads                                                               |
| the old source and tests, the old tables, legacy exports and the old Models paths only legacy used              | **Remove**                                                                                                          |
| `test/spec/target.ts`                                                                                           | **Modify:** re-exports of the package's own types and entries                                                       |
| `tools/db-migrations` registry, `infra/development` provisioning test                                           | **Modify:** the new tables only                                                                                     |

## Subtasks

Base: the integration branch after SPR-04 joined; recheck before dispatch.
Shared resources: the API refusal table and routes → T01; the Worker role → T01; `packages/web/stories` and `packages/web/story-play` → T02; `story-workbench` and `library` → T03; the drop migration, `exports`, the registry and every deletion → T04; the end-to-end suites → T05.
Order: T01 → T02 and T03 in parallel → T04 → T05.

### T01 | API and Worker | Ready

Mechanism: the HTTP routes, refusal statuses, the event stream, the Worker composition.
Outcome: the [HTTP contract](../EPIC.md#http-contract) is served; the API's own tests are rewritten to it (`apps/api/test`, including `http-contract`, `first-story-http`, `dev-stories`, `events-missing-response`), and the old route tests go.
Requirements: API-27, API-31 to API-34, API-42, the Worker set.
Boundaries: no web package; no deletion of legacy Story Play code (T04).
Algorithm: none beyond the contract; every route authenticates, calls one method and maps a refusal through the table.
Tests: API unit and integration suites; `tools/api-integration` journey rewritten to start → passage 1 → choose → passage 2 in scripted mode.
Gate: pnpm check:structure
Stop: a route that needs logic beyond one method call (report; the logic belongs in Story Play).

### T02 | the participant web packages | Ready after T01

Mechanism: `packages/web/stories` and `packages/web/story-play`, their screens, command records and tests.
Outcome: their requirement sets pass, including SPW-5 to SPW-14, SPW-44, STW-16 to STW-25, STW-34, STW-41; the tests citing retired SPW-3, SPW-32, SPW-41 go.
Tests: the packages' unit suites; browser scenarios in T05.
Gate: pnpm check:structure
Stop: a screen state the story view does not report (report it; never derive it in the browser).

### T03 | the developer web packages | Ready after T01

Mechanism: `packages/web/story-workbench` and `packages/web/library` on the new inspection and Library reads.
Outcome: their sets pass at their stated scope; consumers of removed inspection fields are rewritten or the field's requirement is reported.
Gate: pnpm check:structure
Stop: a workbench view that needs data inspection does not expose (report; do not add it without its requirement).

### T04 | retirement | Ready after T02, T03

Mechanism: the deletion of everything legacy and the second migration.
Outcome: the old source and tests (everything in `src/` and `test/` outside `src/renewal/`, `test/spec/` and `test/fixtures/`), the legacy exports and the Models paths only legacy used are deleted; migration `0023_story_play_legacy_drop.sql` drops the old tables; the export map is exactly the six target entries; `target.ts` re-exports; `pnpm repo:footprint` reported.
Algorithm: before the drop runs against any existing development database, D5's condition: every Usage operation referencing a legacy attempt is settled or accounted, else that database is reset whole.
Tests: `test:spec` (SP-150 now passes); every Story Play spec suite; Knip clean.
Gate: pnpm check:structure
Then `src/renewal/*` moves to `src/`, and the entries and the spec loaders follow it.
Stop: any remaining importer of a legacy path.

### T05 | scripted acceptance and documentation | Ready after T04

Mechanism: the browser scenarios and the documents that describe the result.
Outcome: the three scenarios pass in scripted mode on the local stack (`apps/web/e2e`); the Story Play README source map, the runtime views (their _Target_ notes removed), ENGINEERING links and the renewal records are reconciled; every `(not built)` this epic built is removed.
Tests: the web end-to-end suite, one run at a time; demonstrated journey reported as such.
Gate: pnpm check:structure
Stop: a scenario that needs a live model (scripted only; live play needs owner permission).

**Closure:** epic acceptance per [SPR-E1](../EPIC.md); the integration branch joins `main` under the Git lifecycle; the renewal and generation-step folders are archived.
