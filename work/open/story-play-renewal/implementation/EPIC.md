# SPR-E1 | Story Play renewal construction

Builds the [baselined Story Play set](../../../../packages/domain/story-play/REQUIREMENTS.md) behind the [target interface](../E1-INTERFACE.md), judged by the [specification tests](../../../../packages/domain/story-play/test/spec/) and the [verification plan](../VERIFICATION.md). Design: [renewal proposal](../PROPOSAL.md), owner-approved 2026-12-18; model-call semantics: [generation-step design](../../story-play-generation-step/PROPOSAL.md) (D6).

**Standing:** planned 2026-12-18; [plan review 01](../reviews/plan-review-01.md) approved SPR-01 and SPR-02 (built, awaiting their database suites) and found SPR-03 and SPR-04 not ready; revised below, focused re-review of SPR-03 and SPR-04 pending.

**Branch:** integration branch `implementation/story-play-renewal`, cut from `design/story-play-renewal` at the reviewed plan's commit. Each issue has its own branch and worktree and joins the integration branch. The integration branch joins `main` once, after SPR-06 and the epic acceptance.

**Done:** every SP statement's specification test passes at its level (unit, integration, durable); the API journey and the three scripted browser scenarios pass; no old Story Play module, table, route or test remains; `pnpm check:structure` passes; the dependent requirement sets carry no `(not built)` marker this epic was meant to remove. Live funded play is not part of the acceptance and needs its own owner permission.

## Issues

| Issue                                              | Outcome                                                                                                                     | Owns                                                                                                                     | Requires               |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| [SPR-01](spr-01-usage-attempt-clearance/ISSUE.md)  | Usage reads one exact physical attempt's clearance (USG-56) and verifies a replayed reservation without allocating (USG-57) | `packages/commerce/usage`                                                                                                | none                   |
| [SPR-02](spr-02-models-prepared-step/ISSUE.md)     | Models runs a prepared native step with qualified supplier evidence (MOD-35, MOD-36)                                        | `packages/ai/models`                                                                                                     | none                   |
| [SPR-03](spr-03-story-play-core/ISSUE.md)          | Starting, continuing, admission, publication, reads, progress and erasure work on the new tables                            | Story Play `src/db`, `commands/`, `publication/`, `reads/`, `progress/`, `content/`; the new migration; the spec harness | none                   |
| [SPR-04](spr-04-story-play-attempt/ISSUE.md)       | An admitted attempt runs durably: orientation, tools, workspace, guarded model calls, seal, failure, recovery, inspection   | Story Play `steps/`, `writer/`, `workspace/`, `recovery/`, `inspection/`, `workflows/`, `activities/`                    | SPR-01, SPR-02, SPR-03 |
| [SPR-05](spr-05-consumers-and-retirement/ISSUE.md) | The API, Worker and web run on the new surface, the old code and tables are gone, and the scripted journeys pass            | API modules, Worker role, web packages, migration registry, the drop migration                                           | SPR-03, SPR-04         |

SPR-01, SPR-02 and SPR-03 are independent and start together. Collisions: none between them (separate packages; SPR-03 alone writes migrations before SPR-05). SPR-05 writes the second migration.

## Coexistence until SPR-05

The new tables use names no old table uses, so both sets live in one database. SPR-03 T01 first moves the whole old source to `src/legacy/` and the old tests to `test/legacy/` (a mechanical move: paths only, no behavior change), so the new modules take the target folder names. Until SPR-05:

- The old modules stay compiled and wired to the API, Worker and web. They are never edited except by that move and by their deletion.
- New code never imports from `src/legacy/`.
- The entries `./commands`, `./execution`, `./activities`, `./workflows`, `./reads`, `./progress` and `./inspection` keep pointing at the legacy modules. The new `./worker` entry is added in SPR-04.
- The root entry, `./db` and `./schemas` export both the legacy and the new names. The new inspection module is reached by its path, and its entry switches in SPR-05.

The move also changes, and only in these ways: the package scripts (`test`, `test:integration` and `test:traced-tree` point at `test/legacy/`), `tsconfig.json`'s include (`test/legacy` with `test/fixtures`, which stays where it is because the legacy suites and the spec harness share `postgres.ts`), and the export map (the legacy entries target `dist/src/legacy/…`). Knip sees the legacy modules as reachable from their entries and the new ones from theirs and from the spec tests, so neither set reads as unused. If a runtime name would be exported twice from the root, `./db` or `./schemas`, the developer stops and reports it, and the coordinator renames the new one before construction continues.

SPR-05 switches the consumers, then deletes `src/legacy/`, `test/legacy/`, the old tables and the legacy exports. Obligation owner: SPR-05. The SP-150 surface tests pass only then.

D5's liability condition applies to the drop migration: before the old tables are dropped in a database, every Usage operation that references an old Story Play attempt there is settled or accounted. A development database where that cannot be shown is reset whole (`pnpm` reset of the development stack), never partially.

## Data model

Owned by SPR-03 T01, in schema `public` beside Stories, Drizzle tables in `src/db/tables`. Identities are UUIDs minted by Story Play unless stated. Text bodies are stored through Story Play's text storage (Text Versioning chains, kept from today's `content/` and judged by the tests) and referenced by content id; nothing below stores story text inline.

| Table                      | Identity and uniqueness                                                                            | Holds                                                                                                                                                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `story_passage`            | `(story_id, number)` primary; one row per published passage                                        | title, text content id, options (jsonb array of `{label, risk?}`), provenance, profile revision, effective settings (jsonb), Library edition, the documents at hand after it (jsonb array of at most 20 paths, SP-81, SP-162), the step that wrote it (null for an authored passage), `published_at`                      |
| `story_choice`             | `(story_id, passage)` primary (SP-21, SP-170)                                                      | the option index, the actor, the step it admitted                                                                                                                                                                                                                                                                         |
| `story_step`               | `id`; `(story_id, base)` unique, `base` = the passage number it continues from (0 for the opening) | kind (`opening`, `continuation`), mode, the inspection opt-in (opening only), the Stories configuration revision it was admitted on and the capture of SP-52 (jsonb: profile revision and skill versions, reference editions, effective settings, route, work limits), `published_passage` (null until published; unique) |
| `story_attempt`            | `id`; `(step_id, number)` unique; at most one non-final attempt per step (partial unique index)    | state (`admitted`, `running`, `sealed`, `published`, `failed`, `held`, `fenced`), failure reason, the admitting actor, Usage operation id, the cap, the execution reference, start deadline, the sealed proposal (jsonb, paths and options only)                                                                          |
| `story_model_call`         | `id`; `(attempt_id, ordinal)` unique                                                               | the SPG-D01 call record: deadline, recorded input content id, Usage reservation and physical attempt keys, state, result content id and digest, supplier evidence                                                                                                                                                         |
| `story_tool_call`          | `(attempt_id, effect_key)` primary                                                                 | tool name, input digest, state (`applied`, `not_invoked`, `unknown`), result content id                                                                                                                                                                                                                                   |
| `story_workspace_revision` | `(step_id, path, revision)` primary                                                                | content id or a deletion marker, the attempt and tool call that made it                                                                                                                                                                                                                                                   |
| `story_document_class`     | `(library_id, document_id)` primary                                                                | spoiler-sensitive or ordinary (SP-63, SP-160)                                                                                                                                                                                                                                                                             |

| `story_text` | `id` | text bodies through Text Versioning chains (SP-164's four states), a new table beside the legacy `story_play_content`, which goes with the legacy code |

A start's identity is Stories' creation receipt (`(actor, client key)`, [STY-4](../../../../packages/domain/stories/REQUIREMENTS.md#required-behavior)); Story Play keeps no second copy of it. The mode and the inspection opt-in, which are Story Play's part of the start, live on the opening step and join Stories' equality for SP-16.

Indexes for the access paths of SP-165, beyond the keys above: `story_attempt (state, start_deadline)` partial on the non-final states (recovery), `story_attempt (operation_id)` unique, `story_passage (story_id, number desc)`, `story_workspace_revision (step_id, revision)`, `story_model_call (attempt_id, state)`.

Lock order (SP-176). Every admission, publication, close and recovery transition runs inside Usage's `financeTransaction`, which takes Usage's one advisory lock before its body. Inside the body: Stories' story root lock (`lockStoryRoot`, or the lock `createStoryInTransaction` takes), then `story_choice`, then `story_step`, then `story_attempt`, then Document Collections' managed collection rows (`commitManagedEdition`), then Usage's operation and attempt rows. Stories does not depend on Usage and never takes the advisory lock, so a membership change, which takes only Stories' locks, cannot wait in a cycle with an admission. Because the advisory lock serializes every finance transaction and the identity lookups run after it, two identical commands cannot both miss each other's rows; no unique-violation retry is needed. Reads take none of these locks.

## HTTP contract

Owned by SPR-05 T01; every route is a thin call of one [`StoryPlay`](../E1-INTERFACE.md#createstoryplayconfig-storyplay) method. Command routes answer `202` for admitted and replayed alike (API-32) with the method's success body.

| Route                                                                                      | Method                                                       |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `POST /stories`                                                                            | `start`                                                      |
| `GET /stories/starts/:clientKey`                                                           | `readStart`                                                  |
| `POST /stories/:storyId/passages/:number/choice`                                           | `choose` (`{ option, maximum }`)                             |
| `POST /stories/:storyId/attempts/:attemptId/retry`                                         | `retry` (`{ maximum }`)                                      |
| `GET /stories`                                                                             | `listStories`                                                |
| `GET /stories/:storyId`                                                                    | `readStory`                                                  |
| `GET /stories/:storyId/passages` · `/:number`                                              | `listPassages` · `readPassage`                               |
| `GET /stories/:storyId/passages/:number/library` · `/:documentId` · `/:documentId/history` | `readLibrary` · `readLibraryDocument` · `readLibraryHistory` |
| `GET /stories/:storyId/events`                                                             | `subscribe` (server-sent events)                             |

Refusal status, replacing every Story Play entry of the API's `REFUSAL_STATUS` (the old quote, launch, receipt and opening codes go): `invalid_input` 400; `allowance_used_up` 402; `live_writing_unavailable` 403; `not_found` 404; `start_conflict`, `already_chosen`, `out_of_date`, `maximum_changed`, `not_retryable`, `outcome_uncertain` 409; `profile_unavailable`, `experience_unavailable`, `customization_not_offered`, `mode_unavailable`, `inspection_unavailable`, `not_offered` 422; `daily_steps_used_up` 429 with `Retry-After` from `until`; `writing_unavailable`, `writer_busy` 503, `writer_busy` with `Retry-After: 5`. A body carries `code`, `requestId`, and `until` or `maximum` where the refusal has one.

## Verification owners

| Level                          | Owner                               | Point                  |
| ------------------------------ | ----------------------------------- | ---------------------- |
| Spec unit and integration      | the issue that builds the statement | before the issue joins |
| Spec durable                   | SPR-04                              | before SPR-04 joins    |
| Usage and Models suites        | SPR-01, SPR-02                      | before each joins      |
| API journey, browser scenarios | SPR-05                              | epic acceptance        |
| `pnpm check:structure`         | every subtask                       | before handoff         |

Heavy suites run one at a time, so the machine stays responsive. A PostgreSQL suite needs `DB_TEST_ADMIN_URL` to a disposable local instance.

## Closure

When SPR-05 is accepted: the renewal folder is archived, `E1-INTERFACE.md` is retired (the package's types own the surface), `test/spec/target.ts` is replaced by re-exports in SPR-05, the [runtime views](../../../../docs/architecture/runtime/starting-a-story.md) lose their _Target_ notes and describe the new flow, and the [generation-step folder](../../story-play-generation-step/PROPOSAL.md) is archived with it.

## Review 01 disposition

| Finding                        | Disposition                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1 `startedStory` unowned      | SPR-03 accepts only the cases that need no run; every case using `startedStory`, `runAttempt` or `recover` is accepted at SPR-04. Each harness member now has one owner (SPR-03 T02, SPR-04 T03 to T05).                                                                                                                                                   |
| F2 `./schemas` unowned         | SPR-03 T03 owns `src/schemas` (shapes, `checkProposal`, `activityOf`, the refusal set); a duplicate runtime export stops the work ([coexistence](#coexistence-until-spr-05)).                                                                                                                                                                              |
| F3 lock order                  | Restated as the source has it: Usage's advisory lock first, then Stories, Story Play, Collections and Usage rows inside the body; Stories never takes the advisory lock, so no cycle ([data model](#data-model)). Stories creation (`createStoryInTransaction`) and Collections publication (`commitManagedEdition`, DC-34) take the caller's transaction. |
| F4 clearance before close      | `publishStep` closes, then reads `clearance` in the same transaction and rolls the whole transaction back while blocked; `begin` binds the execution; never-started attempts close with a null execution (SPR-03 T04, SPR-04 T03, T04).                                                                                                                    |
| F5 result mapping              | SPR-03 T03 now holds the full table for Stories, Entitlements, `openOperation` and `financeTransaction` results; read and play authorization run before the identity lookup, and SP-22 says so; no unique-violation retry is needed under the advisory lock.                                                                                               |
| F6 data model gaps             | Documents at hand and the SP-52 capture added; access-path indexes named; `story_text` decided as a new table; `story_start` removed.                                                                                                                                                                                                                      |
| F7 move mechanics              | The script, tsconfig, export-map and fixture edits, and Knip's view, are listed in the coexistence rules.                                                                                                                                                                                                                                                  |
| F8 duplicated start identity   | The start's identity is Stories' creation receipt; Story Play adds only `readCreation` ([STY-4](../../../../packages/domain/stories/REQUIREMENTS.md#required-behavior)).                                                                                                                                                                                   |
| F9 fenced and cancelled closes | Stated in SPR-03 T04 (fenced) and SPR-04 T03 (cancelled).                                                                                                                                                                                                                                                                                                  |
| F10 "judged and reused"        | Each such mechanism's handoff records, per legacy file, reused or rewritten and why.                                                                                                                                                                                                                                                                       |
